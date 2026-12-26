import { cleanAttribution, campaignSource } from '@/lib/lead-attribution'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { contactRateLimiter } from '@/lib/redis'
import { sendContactNotification, resend } from '@/lib/resend'
import { client, autoresponderQuery, writeClient } from '@/lib/sanity'
import { parseContactPhone } from '@/lib/phone-input'
import { isShabadVisit, shabadVisitMessage } from '@/lib/shabad-visit'

async function sendDynamicAutoresponder(toName: string, toEmail: string) {
  if (!resend) return

  try {
    // Fetch settings from Sanity
    const settings = await client.fetch(autoresponderQuery)
    if (!settings) return

    const { fromName, fromEmail, subjectLine, messageBody, logoUrl, attachmentUrl, attachmentFilename } = settings

    // Construct highly professional HTML
    const html = `
      <div style="font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <img src="${logoUrl || 'https://bhuwanta.com/logo.png'}" alt="${fromName}" style="height: 76px; width: auto; display: block; margin-bottom: 24px;" />
        <h2 style="color: #002935; font-size: 20px; font-weight: 600; margin-bottom: 16px;">Hello ${toName},</h2>
        <div style="color: #5a6a82; line-height: 1.6; font-size: 15px; white-space: pre-wrap;">${messageBody}</div>
        <br/>
        <div style="margin-top: 32px; padding-top: 24px; border-top: 1px solid #e8ecf2;">
          <p style="color: #002935; font-size: 14px; margin: 0;">Best regards,</p>
          <p style="color: #B69A4E; font-weight: 600; font-size: 14px; margin: 4px 0 0 0;">${fromName || 'Bhuwanta Team'}</p>
        </div>
      </div>
    `

    // Process optional PDF attachment directly from Sanity CDN
    const attachments = []
    if (attachmentUrl) {
      try {
        const pdfRes = await fetch(attachmentUrl)
        const pdfBuffer = Buffer.from(await pdfRes.arrayBuffer())
        attachments.push({
          filename: attachmentFilename || 'Bhuwanta_Brochure.pdf',
          content: pdfBuffer,
        })
      } catch (e) {
        console.error('Failed to attach PDF buffer:', e)
      }
    }

    // Send the email
    const { error } = await resend.emails.send({
      from: `${fromName || 'Bhuwanta'} <${fromEmail || 'info@bhuwanta.com'}>`,
      to: toEmail,
      subject: subjectLine || 'Thank you for contacting us',
      html,
      attachments: attachments.length > 0 ? attachments : undefined
    })

    if (error) {
      console.error('Resend Autoresponder Error:', error)
    }
  } catch (err) {
    console.error('Failed to send dynamic autoresponder:', err)
  }
}

export async function POST(request: NextRequest) {
  try {
    // Rate limiting
    if (contactRateLimiter) {
      const ip = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown'
      const { success, remaining } = await contactRateLimiter.limit(ip)
      if (!success) {
        return NextResponse.json(
          { error: 'Too many requests. Please try again later.' },
          { status: 429, headers: { 'X-RateLimit-Remaining': remaining.toString() } }
        )
      }
    }

    const body = await request.json()
    const { name, email, phone, location, project, enquiryType, sourcePage, referredBy, shabadVisit } = body
    let message = body.message
    if (shabadVisit !== undefined) {
      if (typeof name !== 'string' || !name.trim() || typeof project !== 'string' || !project.trim().toUpperCase().startsWith('COLLABORATE COUNTY')
        || location !== 'Shabad' || enquiryType !== 'Site Visit' || body.shabadVisitConsent !== true
        || !isShabadVisit(shabadVisit)) {
        return NextResponse.json(
          { error: 'Check the Shabad visit date, preferred time and consent before submitting.' },
          { status: 400 }
        )
      }
      // The same validated request goes to both CRMs and the sales notification.
      message = shabadVisitMessage(shabadVisit)
    }

    const attribution = cleanAttribution(body.attribution)
    const campaign = campaignSource(attribution)
    const attributedSource = `${campaign ? campaign + ' | ' : ''}${sourcePage || 'Website'}`
    const attributionNote = Object.keys(attribution).length ? `\nCampaign metadata (browser supplied): ${JSON.stringify(attribution)}` : ''

    // Create a summarized budget string for CRM (Sanity/Supabase) backwards compatibility
    const locationStr = location && location !== 'Not Sure' ? `Location: ${location} | ` : ''
    const budget = `${locationStr}Project: ${project} | Type: ${enquiryType} | Message: ${message}`

    // Validation — email is optional (short-form lead capture only asks name + phone)
    if (!name || !phone) {
      return NextResponse.json(
        { error: 'Name and phone are required.' },
        { status: 400 }
      )
    }

    const parsedPhone = typeof phone === 'string' ? parseContactPhone(phone) : null
    if (!parsedPhone) {
      return NextResponse.json(
        { error: 'Please provide a valid mobile number, including the country code for numbers outside India.' },
        { status: 400 }
      )
    }
    const savedPhone = parsedPhone.storageValue

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: 'Please provide a valid email address.' },
        { status: 400 }
      )
    }

    // Insert into Sanity (Primary CRM)
    let leadId = ''
    try {
      const savedLead = await writeClient.create({
        _type: 'lead',
        name,
        email: email || '',
        phone: savedPhone,
        budget: budget || '',
        sourcePage: attributedSource,
        attribution,
        referredBy: referredBy || '',
        status: 'new',
      })
      leadId = savedLead._id
    } catch (dbError) {
      console.warn('Sanity insert failed (falling back to Supabase CRM):', dbError)
    }

    // Backup / Primary into Supabase (Guarantees lead retention)
    try {
      const supabase = createServiceClient()
      
      // Extract download item if it's a download
      const isDownload = enquiryType?.includes('Document Download')
      const downloadedItem = isDownload ? enquiryType.replace('Document Download: ', '') : null

      const insertQuery = supabase
        .from('leads')
        .insert({
          name,
          email: email || '',
          phone: savedPhone,
          message: `${message || ''}${attributionNote}`,
          location: location && location !== 'All' ? location : null,
          project: project && project !== 'Not Sure' ? project : null,
          enquiry_type: enquiryType || 'Website Inquiry',
          downloaded_item: downloadedItem,
          source_page: attributedSource,
          referred_by: referredBy || null,
          status: 'new',
        })

      let supabaseLead: { id: string } | null = null
      let backupError: unknown = null
      if (typeof insertQuery?.select === 'function') {
        const res = await insertQuery.select('id').single()
        supabaseLead = res.data
        backupError = res.error
      } else {
        const res = await insertQuery
        backupError = res?.error
      }

      if (backupError) throw backupError
      if (!leadId && supabaseLead?.id) {
        leadId = supabaseLead.id
      }
    } catch (backupErr) {
      console.error('Supabase insert error:', backupErr)
    }

    if (!leadId) {
      return NextResponse.json(
        { error: 'Failed to save your message. Please try again.' },
        { status: 500 }
      )
    }

    // Send emails (non-blocking, don't fail the request) — the autoresponder and
    // reply-to both need a real email, which short-form (name + phone only) leads
    // won't have, so skip the lead-facing emails and just notify the team.
    try {
      await Promise.all([
        sendContactNotification({ name, email, phone: savedPhone, location, project, enquiryType, message, sourcePage: attributedSource, referredBy }),
        ...(email ? [sendDynamicAutoresponder(name, email)] : []),
      ])
    } catch (emailError) {
      console.error('Email send error:', emailError)
      // Don't fail the request, lead is saved
    }

    return NextResponse.json({ success: true, leadId, message: 'Message sent successfully!' })
  } catch (error) {
    console.error('Contact API error:', error)
    return NextResponse.json(
      { error: 'Something went wrong. Please try again.' },
      { status: 500 }
    )
  }
}

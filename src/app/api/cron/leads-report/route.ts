import { after, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { mailer as resend } from '@/lib/email/send';
import { generateExcelBuffer, generateMasterExcelBuffer, generatePDFBuffer, formatLead } from '@/lib/reports/generator';
import { buildReportDownloadUrl } from '@/lib/reports/token';
import { sendSystemMonitoringAlert } from '@/lib/monitoring/alerts';
import { checkFacebookLogins } from '@/lib/meta-forms-sync';
import { finishReportLog, pruneReportLog, reportTag, startReportLog } from '@/lib/whatsapp/report-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const supabase = createClient(supabaseUrl, supabaseServiceKey);

/** WhatsApp's own reason, short enough for the audit log. */
function metaErrorText(body: string, status: number): string {
  try {
    const e = JSON.parse(body)?.error;
    return String(e?.error_data?.details || e?.error_user_msg || e?.message || `WhatsApp error ${status}`);
  } catch {
    return `WhatsApp error ${status}`;
  }
}

export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get('authorization');
    if (
      process.env.CRON_SECRET && 
      authHeader !== `Bearer ${process.env.CRON_SECRET}` && 
      process.env.NODE_ENV === 'production'
    ) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // This job runs several times a day, so it also notices when a Facebook login has ended and emails an alert
    after(checkFacebookLogins(supabase));

    const nowUtc = new Date();

    // Helper functions for clean IST formatting (directly from UTC dates, avoiding double-offset)
    const formatIstDate = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });
    const formatIstTime = (d: Date) => d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
    const formatIstDateTime = (d: Date) => `${formatIstDate(d)}, ${formatIstTime(d)}`;

    // Current date and yesterday date in IST (YYYY-MM-DD)
    const todayIstStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(nowUtc);
    const yesterdayUtc = new Date(nowUtc.getTime() - 24 * 60 * 60 * 1000);
    const yesterdayIstStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(yesterdayUtc);

    // Allow ?testHour=6 to simulate a specific IST hour (for testing all slots)
    const url = new URL(request.url);
    const testHourParam = url.searchParams.get('testHour');
    const istHour = testHourParam 
      ? parseInt(testHourParam, 10) 
      : parseInt(new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }).format(nowUtc), 10);

    const attachments: any[] = [];
    let emailFailure = '';
    const dateStr = todayIstStr;
    let reportPeriod = '';
    let slotTitle = '';
    let slotSheetName = '';
    let startSlotDate: Date;
    let endSlotDate: Date;
    let coverageWindowText = '';
    let isMaster = false;
    let emailHtml = '';
    let slotCode = '6';

    if (istHour >= 20) {
      // 9 PM Report: 6 PM → 9 PM
      reportPeriod = '9 PM Report (6 PM – 9 PM)';
      slotCode = '21';
      slotTitle = 'Leads (6 PM – 9 PM)';
      slotSheetName = 'Slot (6 PM - 9 PM)';
      startSlotDate = new Date(`${todayIstStr}T18:00:00+05:30`);
      endSlotDate = new Date(`${todayIstStr}T21:00:00+05:30`);
      coverageWindowText = `${formatIstDateTime(startSlotDate)} – ${formatIstDateTime(endSlotDate)}`;
    } else if (istHour >= 17) {
      // 6 PM Master Report: 3 PM → 6 PM + today total + all-time
      reportPeriod = '6 PM Master Report';
      slotCode = '18';
      slotTitle = 'Leads (3 PM – 6 PM)';
      slotSheetName = 'Slot (3 PM - 6 PM)';
      startSlotDate = new Date(`${todayIstStr}T15:00:00+05:30`);
      endSlotDate = new Date(`${todayIstStr}T18:00:00+05:30`);
      isMaster = true;
      coverageWindowText = `${formatIstDateTime(startSlotDate)} – ${formatIstDateTime(endSlotDate)} (Slot) + Today & All-Time Master`;
    } else if (istHour >= 14) {
      // 3 PM Report: 12 PM → 3 PM
      reportPeriod = '3 PM Report (12 PM – 3 PM)';
      slotCode = '15';
      slotTitle = 'Leads (12 PM – 3 PM)';
      slotSheetName = 'Slot (12 PM - 3 PM)';
      startSlotDate = new Date(`${todayIstStr}T12:00:00+05:30`);
      endSlotDate = new Date(`${todayIstStr}T15:00:00+05:30`);
      coverageWindowText = `${formatIstDateTime(startSlotDate)} – ${formatIstDateTime(endSlotDate)}`;
    } else if (istHour >= 11) {
      // 12 PM Report: 9 AM → 12 PM
      reportPeriod = '12 PM Report (9 AM – 12 PM)';
      slotCode = '12';
      slotTitle = 'Leads (9 AM – 12 PM)';
      slotSheetName = 'Slot (9 AM - 12 PM)';
      startSlotDate = new Date(`${todayIstStr}T09:00:00+05:30`);
      endSlotDate = new Date(`${todayIstStr}T12:00:00+05:30`);
      coverageWindowText = `${formatIstDateTime(startSlotDate)} – ${formatIstDateTime(endSlotDate)}`;
    } else if (istHour >= 8) {
      // 9 AM Report: 6 AM → 9 AM
      reportPeriod = '9 AM Report (6 AM – 9 AM)';
      slotCode = '9';
      slotTitle = 'Leads (6 AM – 9 AM)';
      slotSheetName = 'Slot (6 AM - 9 AM)';
      startSlotDate = new Date(`${todayIstStr}T06:00:00+05:30`);
      endSlotDate = new Date(`${todayIstStr}T09:00:00+05:30`);
      coverageWindowText = `${formatIstDateTime(startSlotDate)} – ${formatIstDateTime(endSlotDate)}`;
    } else {
      // 6 AM Master Report: 9 PM yesterday → 6 AM today
      reportPeriod = '6 AM Master Report (Yesterday 9 PM – Today 6 AM)';
      slotTitle = 'Leads (Yesterday 9 PM – Today 6 AM)';
      slotSheetName = 'Slot (9 PM - 6 AM)';
      startSlotDate = new Date(`${yesterdayIstStr}T21:00:00+05:30`);
      endSlotDate = new Date(`${todayIstStr}T06:00:00+05:30`);
      isMaster = true;
      coverageWindowText = `${formatIstDateTime(startSlotDate)} – ${formatIstDateTime(endSlotDate)} (Yesterday 9 PM to Today 6 AM)`;
    }

    const startUtc = startSlotDate.toISOString();
    const endUtc = endSlotDate.toISOString();
    const startOfTodayUtc = new Date(`${todayIstStr}T00:00:00+05:30`).toISOString();

    let slotLeadsCount = 0;
    let todayLeadsCount = 0;
    let allTimeCount = 0;

    if (isMaster) {
      // ── Master reports: 3 PDFs (slot + today + all-time) + 1 Master Excel Workbook ──
      const { data: allTimeLeads, error: masterLeadsErr } = await supabase
        .from('leads')
        .select('*')
        .order('created_at', { ascending: false });

      if (masterLeadsErr) {
        console.error('Supabase error fetching leads for master report:', masterLeadsErr);
        return NextResponse.json({ error: masterLeadsErr.message }, { status: 500 });
      }

      if (allTimeLeads) {
        const allTime = allTimeLeads.map(formatLead);

        // Slot leads bounded by [startUtc, endUtc] to avoid double counting across slots
        const slotLeadsRaw = allTimeLeads.filter((l: any) => l.created_at >= startUtc && l.created_at <= endUtc);

        // Today's leads bounded up to endUtc
        const todayLeadsRaw = allTimeLeads.filter((l: any) => l.created_at >= startOfTodayUtc && l.created_at <= endUtc);

        const slotLeads = slotLeadsRaw.map(formatLead);
        const todayLeads = todayLeadsRaw.map(formatLead);

        slotLeadsCount = slotLeads.length;
        todayLeadsCount = todayLeads.length;
        allTimeCount = allTime.length;

        const generationDateStr = `${formatIstDate(nowUtc)}, ${formatIstTime(nowUtc)}`;

        attachments.push({ filename: `1_slot_leads_${dateStr}.pdf`, content: await generatePDFBuffer(slotLeads, slotTitle, { generationDate: generationDateStr }) });
        attachments.push({ filename: `2_total_leads_today_${dateStr}.pdf`, content: await generatePDFBuffer(todayLeads, 'Total Leads Today', { generationDate: generationDateStr }) });
        attachments.push({ filename: `3_total_leads_all_time_${dateStr}.pdf`, content: await generatePDFBuffer(allTime, 'Total Leads All Time', { generationDate: generationDateStr }) });

        // Master Excel containing all 3 sheets: Slot, Today Total, All Time
        attachments.push({ 
          filename: `leads_master_report_${dateStr}.xlsx`, 
          content: generateMasterExcelBuffer(slotLeads, todayLeads, allTime, slotSheetName) 
        });

        emailHtml = `
          <h2>Bhuwanta ${reportPeriod}</h2>
          <p>Attached are the 3 Master PDF reports and the complete Master Excel workbook.</p>
          ${slotLeads.length === 0 && todayLeads.length === 0 ? '<p style="color:red; font-weight:bold;">Notice: No new leads came in during this period.</p>' : ''}
          <ul>
            <li><strong>Slot Leads (${slotTitle}):</strong> ${slotLeads.length} leads</li>
            <li><strong>Total Leads Today:</strong> ${todayLeads.length} leads</li>
            <li><strong>Total Leads All Time:</strong> ${allTime.length} leads</li>
          </ul>
        `;
      }
    } else {
      // ── Regular slot reports: PDF + Excel (bounded by startUtc and endUtc) ──
      const { data: leads, error: slotLeadsErr } = await supabase
        .from('leads')
        .select('*')
        .gte('created_at', startUtc)
        .lte('created_at', endUtc)
        .order('created_at', { ascending: false });

      if (slotLeadsErr) {
        console.error('Supabase error fetching leads for slot report:', slotLeadsErr);
        return NextResponse.json({ error: slotLeadsErr.message }, { status: 500 });
      }

      const reportData = leads ? leads.map(formatLead) : [];
      slotLeadsCount = reportData.length;
      const reportTitle = `Bhuwanta Leads - ${reportPeriod}`;
      const generationDateStr = `${formatIstDate(nowUtc)}, ${formatIstTime(nowUtc)}`;

      attachments.push({ filename: `leads_report_${dateStr}.xlsx`, content: generateExcelBuffer(reportData, slotSheetName) });
      attachments.push({ filename: `leads_report_${dateStr}.pdf`, content: await generatePDFBuffer(reportData, reportTitle, { generationDate: generationDateStr }) });

      emailHtml = `
        <h2>Bhuwanta Leads Report</h2>
        <p>Attached is the leads report for <strong>${reportPeriod}</strong>.</p>
        ${reportData.length === 0 ? '<p style="color:red; font-weight:bold;">Notice: No new leads came in during this period.</p>' : ''}
        <p>Total leads in this report: <strong>${reportData.length}</strong></p>
      `;
    }

    if (attachments.length > 0) {
      const fromEmail = process.env.RESEND_FROM_EMAIL || 'info@bhuwanta.com';
      
      const testEmail = url.searchParams.get('testEmail');
      const testWaPhone = url.searchParams.get('testWaPhone');
      
      // -- 1. Send Emails --
      if (!testWaPhone) { // Skip emails if testing only WA
        let emailList: string[] = ['bhuwanta9@gmail.com'];
        
        if (testEmail) {
          emailList = [testEmail];
        } else {
          const { data: recipients } = await supabase.from('report_recipients').select('*');
          if (recipients && recipients.length > 0) {
            const filteredEmails = recipients
              .filter((r: any) => !r.report_times || r.report_times.length === 0 || r.report_times.includes(slotCode))
              .map((r: any) => r.email);
            
            const dbMaster = recipients.find((r: any) => r.email === 'bhuwanta9@gmail.com');
            if (dbMaster) {
              emailList = [...new Set([...filteredEmails])];
            } else {
              emailList = [...new Set(['bhuwanta9@gmail.com', ...filteredEmails])];
            }
          }
        }

        const { error: emailError } = await resend.emails.send({
          from: `Bhuwanta Reports <${fromEmail}>`,
          to: emailList,
          subject: `[Bhuwanta CRM] ${reportPeriod}${testEmail ? ' (TEST)' : ''}`,
          html: emailHtml + `<br/><p><small>This is an automated system email.</small></p>`,
          attachments
        });

        if (emailError) {
          console.error('Resend Error:', emailError);
          emailFailure = emailError.message;
          if (testEmail) return NextResponse.json({ error: emailError.message }, { status: 500 });
        }
      }

      // -- 2. Send WhatsApp Messages --
      if (!testEmail) { // Skip WA if testing only email
        let waList: string[] = [];
        const toWaDigits = (value: unknown) => {
          const raw = String(value || '').replace(/\D/g, '');
          return raw.length === 10 ? `91${raw}` : raw;
        };
        const { data: waRecipients } = await supabase.from('whatsapp_report_recipients').select('*');
        // Names for the audit log
        const waNames = new Map<string, string | null>((waRecipients || []).map((r: any) => [toWaDigits(r.phone_number), r.name || null]));
        if (testWaPhone) {
          waList = [toWaDigits(testWaPhone)];
        } else {
          if (waRecipients && waRecipients.length > 0) {
            waList = [...new Set(
              waRecipients
                .filter((r: any) => !r.report_times || r.report_times.length === 0 || r.report_times.includes(slotCode))
                .map((r: any) => toWaDigits(r.phone_number))
                .filter((p: string) => p.length >= 10)
            )];
          }
        }

        if (waList.length > 0) {
          const waToken = process.env.WHATSAPP_ACCESS_TOKEN;
          const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;

          if (waToken && waPhoneId) {
            let waDeliveredCount = 0;
            let waAuthFailureMessage: string | null = null;
            let waLastStatusCode: number | null = null;

            // Generate secure, signed download URL for the Excel report (valid 24h)
            const downloadUrl = buildReportDownloadUrl({
              slotCode,
              period: reportPeriod,
              sheetName: slotSheetName,
              startUtc,
              endUtc: endSlotDate.toISOString(),
              isMaster,
              todayStr: todayIstStr,
            });

            // Deliver template summary with secure download link to each recipient
            for (const phone of waList) {
              const formattedCurrentDate = formatIstDate(nowUtc);
              const formattedCurrentTime = formatIstTime(nowUtc);

              // Build lead counts summary and download link for template param {{4}}
              // Note: Meta WhatsApp template parameters strictly forbid newline/tab characters
              let leadCountsSummary = '';
              if (isMaster) {
                leadCountsSummary = `Slot Leads: ${slotLeadsCount} • Total Today: ${todayLeadsCount} • All-Time: ${allTimeCount} • Download Excel: ${downloadUrl}`;
              } else {
                leadCountsSummary = `Total Leads in Slot: ${slotLeadsCount} • Download Excel: ${downloadUrl}`;
              }

              // Audit log: a failure here never stops the report from going out
              const logId = await startReportLog({
                report_date: todayIstStr,
                slot_code: slotCode,
                report_period: reportPeriod,
                slot_leads: slotLeadsCount,
                today_leads: isMaster ? todayLeadsCount : null,
                all_time_leads: isMaster ? allTimeCount : null,
                is_test: !!testWaPhone || !!testHourParam,
                recipient_name: waNames.get(phone) ?? null,
                phone_number: phone,
              });
              let waSendError = 'Could not reach WhatsApp';
              const sentMessageId = async (res: Response): Promise<string | null> =>
                (await res.json().catch(() => null))?.messages?.[0]?.id ?? null;

              // Try sending via Template Message first (works outside 24-hour window)
              let templateSent = false;
              try {
                const templateRes = await fetch(`https://graph.facebook.com/v19.0/${waPhoneId}/messages`, {
                  method: 'POST',
                  headers: {
                    'Authorization': `Bearer ${waToken}`,
                    'Content-Type': 'application/json'
                  },
                  body: JSON.stringify({
                    messaging_product: 'whatsapp',
                    to: phone,
                    ...reportTag(logId),
                    type: 'template',
                    template: {
                      name: 'crm_leads_report',
                      language: { code: 'en' },
                      components: [
                        {
                          type: 'body',
                          parameters: [
                            { type: 'text', text: reportPeriod.replace(/[\r\n\t]+/g, ' ').trim() },
                            { type: 'text', text: `${formattedCurrentDate} at ${formattedCurrentTime}`.replace(/[\r\n\t]+/g, ' ').trim() },
                            { type: 'text', text: coverageWindowText.replace(/[\r\n\t]+/g, ' ').trim() },
                            { type: 'text', text: leadCountsSummary.replace(/[\r\n\t]+/g, ' • ').trim() }
                          ]
                        }
                      ]
                    }
                  })
                });

                if (templateRes.ok) {
                  templateSent = true;
                  waDeliveredCount++;
                  await finishReportLog(logId, { ok: true, method: 'template', messageId: await sentMessageId(templateRes) });
                  console.log(`✅ WhatsApp template report sent to ${phone}`);
                } else {
                  const errBody = await templateRes.text();
                  waLastStatusCode = templateRes.status;
                  waSendError = metaErrorText(errBody, templateRes.status);
                  if (templateRes.status === 401 || templateRes.status === 403 || errBody.includes('OAuthException') || errBody.includes('190')) {
                    waAuthFailureMessage = errBody;
                  }
                  console.warn(`⚠️ Template send failed for ${phone} (${templateRes.status}): ${errBody}. Falling back to free-form text.`);
                }
              } catch (e) {
                console.warn(`⚠️ Template send error for ${phone}:`, e, '. Falling back to free-form text.');
              }

              // Fallback: Send free-form text if template failed (only works within 24-hour window)
              if (!templateSent) {
                let summaryText = `📊 *Automated Bhuwanta CRM Report*\n\n` +
                  `*Report:* ${reportPeriod}\n` +
                  `*Generated:* ${formattedCurrentDate} at ${formattedCurrentTime}\n` +
                  `*Coverage Window:*\n${coverageWindowText}\n\n`;

                if (isMaster) {
                  summaryText += `*Slot Leads:* ${slotLeadsCount}\n` +
                    `*Total Leads Today:* ${todayLeadsCount}\n` +
                    `*Total Leads All-Time:* ${allTimeCount}\n\n`;
                } else {
                  summaryText += `*Total Leads in Slot:* ${slotLeadsCount}\n\n`;
                }

                summaryText += `📥 *Download Excel Report:*\n${downloadUrl}`;
                let textSent = false;

                try {
                  const textRes = await fetch(`https://graph.facebook.com/v19.0/${waPhoneId}/messages`, {
                    method: 'POST',
                    headers: {
                      'Authorization': `Bearer ${waToken}`,
                      'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                      messaging_product: 'whatsapp',
                      to: phone,
                      ...reportTag(logId),
                      type: 'text',
                      text: { body: summaryText }
                    })
                  });

                  if (!textRes.ok) {
                    const textErr = await textRes.text();
                    waLastStatusCode = textRes.status;
                    waSendError = metaErrorText(textErr, textRes.status);
                    if (textRes.status === 401 || textRes.status === 403 || textErr.includes('OAuthException') || textErr.includes('190')) {
                      waAuthFailureMessage = textErr;
                    }
                    console.error(`❌ WhatsApp text send also failed for ${phone} (${textRes.status}): ${textErr}`);
                  } else {
                    waDeliveredCount++;
                    textSent = true;
                    await finishReportLog(logId, { ok: true, method: 'text', messageId: await sentMessageId(textRes) });
                    console.log(`✅ WhatsApp text report sent to ${phone} (fallback)`);
                  }
                } catch (e) {
                  console.error(`❌ WhatsApp text send error for ${phone}:`, e);
                }
                if (!textSent) await finishReportLog(logId, { ok: false, error: waSendError });
              }
            }

            // The audit log keeps 45 days
            if (!testWaPhone) await pruneReportLog(nowUtc);

            // CRITICAL AUDIT GATE: If all WhatsApp deliveries failed due to Meta token/auth failure, alert the team immediately
            if (waList.length > 0 && waDeliveredCount === 0 && waAuthFailureMessage) {
              console.error(`🚨 Critical: WhatsApp report delivery failed for all ${waList.length} recipient(s) due to Meta Auth Error (${waLastStatusCode}): ${waAuthFailureMessage}`);

              await sendSystemMonitoringAlert({
                title: `WhatsApp Leads Report Delivery Failed (${reportPeriod})`,
                triggeredBy: 'Cron: /api/cron/leads-report',
                cooldownKey: 'wa-leads-report-auth-401',
                cooldownSeconds: 7200, // 2-hour cooldown to avoid notification flood
                items: [
                  {
                    service: 'Meta WhatsApp Cloud API',
                    status: 'CRITICAL',
                    message: 'WhatsApp leads report message rejected by Meta Cloud API.',
                    details: `HTTP ${waLastStatusCode || 401}: ${waAuthFailureMessage}`,
                    actionRequired: 'Generate a Permanent System User Token in Meta Business Suite and update WHATSAPP_ACCESS_TOKEN in Vercel Project Settings.'
                  },
                  {
                    service: 'Email Leads Report (Resend)',
                    status: emailFailure ? 'CRITICAL' : 'HEALTHY',
                    message: emailFailure ? `Email leads report was not sent: ${emailFailure}` : 'Email leads report delivered successfully to email recipients.',
                    details: `Generated ${attachments.length} attachments (Excel + PDF).`
                  },
                  {
                    service: 'Supabase CRM Database',
                    status: 'HEALTHY',
                    message: 'Fetched lead records successfully for reporting window.',
                    details: `Slot leads count: ${slotLeadsCount}`
                  }
                ]
              }).catch(err => console.error('[Monitoring] Error triggering WhatsApp failure alert:', err));

              return NextResponse.json(
                {
                  success: false,
                  period: reportPeriod,
                  error: 'WhatsApp delivery failed due to invalid or expired Meta access token.',
                  metaStatus: waLastStatusCode || 401,
                  details: waAuthFailureMessage,
                  attachmentsGenerated: attachments.length
                },
                { status: 502 }
              );
            }
          } else {
            console.warn('WhatsApp API credentials are not configured.');
            if (testWaPhone) return NextResponse.json({ error: 'WhatsApp API credentials missing' }, { status: 500 });
          }
        }
      }
    }

    // WhatsApp reports went out above; the job is still marked as failed so the missing email is noticed
    if (emailFailure) return NextResponse.json({ success: false, period: reportPeriod, error: `The email report was not sent: ${emailFailure}` }, { status: 502 });
    return NextResponse.json({ success: true, period: reportPeriod, attachmentsGenerated: attachments.length });
  } catch (err: unknown) {
    console.error('Cron Error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}

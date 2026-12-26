import { ImageResponse } from 'next/og'
import { NextRequest } from 'next/server'
import { getActiveLogoDataUrl, getPublicBranding } from '@/lib/branding-public'
import { getBrandInitials } from '@/lib/branding-types'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const branding = await getPublicBranding()
  const title = searchParams.get('title') || branding.name || 'Bhuwanta'
  const subtitle = searchParams.get('subtitle') || 'Your Land. Your Legacy.'
  const logoSrc = await getActiveLogoDataUrl()
  const initials = getBrandInitials(branding.name || 'Bhuwanta')

  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#00291e',
          backgroundImage: 'linear-gradient(135deg, #00291e 0%, #003325 50%, #00291e 100%)',
          padding: '60px',
        }}
      >
        {/* Decorative elements */}
        <div
          style={{
            position: 'absolute',
            top: '-100px',
            right: '-100px',
            width: '400px',
            height: '400px',
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(186, 152, 50, 0.15) 0%, transparent 70%)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            bottom: '-100px',
            left: '-100px',
            width: '400px',
            height: '400px',
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(186, 152, 50, 0.1) 0%, transparent 70%)',
          }}
        />

        {/* Logo area */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '40px',
          }}
        >
          {logoSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoSrc}
              alt="Bhuwanta"
              width={220}
              height={220}
              style={{
                width: '220px',
                height: '220px',
                borderRadius: '9999px',
                objectFit: 'contain',
              }}
            />
          ) : (
            <div
              style={{
                width: '180px',
                height: '180px',
                borderRadius: '9999px',
                border: '6px solid #c4a55a',
                backgroundColor: '#00291e',
                color: '#c4a55a',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '72px',
                fontWeight: 800,
              }}
            >
              {initials}
            </div>
          )}
        </div>

        {/* Title */}
        <div
          style={{
            fontSize: '56px',
            fontWeight: 800,
            color: '#f0f0f5',
            textAlign: 'center',
            lineHeight: 1.2,
            maxWidth: '900px',
            marginBottom: '16px',
          }}
        >
          {title}
        </div>

        {/* Subtitle */}
        <div
          style={{
            fontSize: '24px',
            color: '#8888a0',
            textAlign: 'center',
            maxWidth: '700px',
          }}
        >
          {subtitle}
        </div>

        {/* Bottom bar */}
        <div
          style={{
            position: 'absolute',
            bottom: '0',
            left: '0',
            right: '0',
            height: '4px',
            background: 'linear-gradient(90deg, #B69A4E 0%, #003d4f 50%, #B69A4E 100%)',
          }}
        />
      </div>
    ),
    {
      width: 1200,
      height: 630,
    }
  )
}

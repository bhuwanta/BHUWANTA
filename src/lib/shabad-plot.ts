// Collaborate County's layout marks 1A–39 as commercial and 255–296 as
// mortgaged. A residential number is an enquiry reference, never a stock claim.
export function parseShabadPlot(value: string | null): string | null {
  if (!value || !/^[1-9]\d{1,2}$/.test(value)) return null
  return Number(value) >= 40 && Number(value) <= 254 ? value : null
}

export function shabadPlotHref(slug: string, number: string, group?: string) {
  if (slug !== 'collaborate-county' || group !== 'Available') return null
  const plot = parseShabadPlot(number)
  return plot ? `/shabad-open-plots?plot=${plot}#book-visit` : null
}

export function shabadWhatsAppMessage(plot: string | null) {
  const greeting = 'Hi Bhuwanta, I am interested in Collaborate County plots in Shabad. Please share available plot sizes, the total cost breakdown and site visit options.'
  return plot ? `${greeting} Selected plot: ${plot}.` : greeting
}

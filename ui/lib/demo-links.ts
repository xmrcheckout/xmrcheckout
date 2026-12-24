// Pages in the public tour that stand in for a customer's payment page.
export const demoInvoiceHref = (invoiceId: string) => `/tour?tab=invoice&id=${encodeURIComponent(invoiceId)}`;

// next.config.mjs sends /pay/demo_link_… here, so a copied demo link or a scanned sample sign works.
export const demoPaymentLinkHref = (linkId: string) => `/tour?tab=invoice&link=${encodeURIComponent(linkId)}`;

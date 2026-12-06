// ---------------------------------------------------------------------------
// Admin WhatsApp alert hook (Safar Updates, 5 Dec 2026 — Update 2).
//
// The codebase has NO WhatsApp sending integration today (the only
// WhatsApp code is share/deep links in the passenger app), so this is
// a deliberately thin, clearly-marked integration point:
//
//   To enable WhatsApp admin alerts, set in the backend environment:
//     ADMIN_WHATSAPP_NUMBER      Recipient, e.g. +923001234567
//     WHATSAPP_ALERT_WEBHOOK_URL HTTPS endpoint of your WhatsApp
//                                provider (Meta Cloud API relay, Twilio
//                                function, or any BSP webhook) that
//                                accepts a JSON POST: { to, message }
//     WHATSAPP_ALERT_WEBHOOK_TOKEN (optional) sent as
//                                "Authorization: Bearer <token>"
//
// When those are not set, sendAdminWhatsAppMessage is a safe no-op
// that reports { configured: false } — the dashboard popup and the
// admin email alert still fire. Nothing here ever throws: a WhatsApp
// failure must never affect ride creation.
// ---------------------------------------------------------------------------

async function sendAdminWhatsAppMessage(message) {
    const to = process.env.ADMIN_WHATSAPP_NUMBER?.trim();
    const webhookUrl = process.env.WHATSAPP_ALERT_WEBHOOK_URL?.trim();

    if (!to || !webhookUrl) {
        return { configured: false, sent: false };
    }

    try {
        const headers = { "Content-Type": "application/json" };
        const token = process.env.WHATSAPP_ALERT_WEBHOOK_TOKEN?.trim();
        if (token) headers.Authorization = `Bearer ${token}`;

        const response = await fetch(webhookUrl, {
            method: "POST",
            headers,
            body: JSON.stringify({ to, message }),
        });

        if (!response.ok) {
            return {
                configured: true,
                sent: false,
                error: `WhatsApp webhook responded ${response.status}`,
            };
        }

        return { configured: true, sent: true };
    } catch (error) {
        return { configured: true, sent: false, error: error.message };
    }
}

module.exports = { sendAdminWhatsAppMessage };

/**
 * The only serializer customer-facing code may use for a ticket.
 *
 * It is a whitelist, not a blacklist: internal notes, the assignee's identity,
 * the team, handoff data and the history are simply never copied. A field added
 * to the model later stays invisible to customers until it is added here.
 */
const idOf = (v) => String(v?._id ?? v ?? '');

export function toCustomerView(t, { withMessages = true } = {}) {
    const o = typeof t.toObject === 'function' ? t.toObject() : t;
    const out = {
        id: idOf(o._id),
        ticketNumber: o.ticketNumber,
        subject: o.subject,
        category: o.category,
        status: o.status,
        links: {
            deal: o.links?.deal ? idOf(o.links.deal) : null,
            campaign: o.links?.campaign ? idOf(o.links.campaign) : null,
            transaction: o.links?.transaction ? idOf(o.links.transaction) : null,
        },
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
    };
    if (withMessages) {
        out.description = o.description;
        out.messages = (o.messages ?? [])
            .filter((m) => m.kind === 'customer' || m.kind === 'public_reply')
            .map((m) => ({
                id: idOf(m._id),
                from: m.kind === 'customer' ? 'you' : 'support',
                // Admins are never named to a customer.
                authorLabel: m.kind === 'customer' ? 'You' : 'Marqueiver Support',
                body: m.body,
                createdAt: m.createdAt,
            }));
    }
    return out;
}
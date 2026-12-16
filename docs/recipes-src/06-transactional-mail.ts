import { cloudflareTransport, renderTemplate } from "../../src/mail/index.ts";

export const sendPaidMail = async (orderNumber: string, buyerEmail: string): Promise<string> => {
  const template = "Hi {{name}}, your order {{order}} is paid.";
  const vars = { name: "Ana", order: orderNumber };
  const sent = await cloudflareTransport(env.EMAIL).send({
    from: { address: "shop@example.com", name: "My Shop" },
    to: buyerEmail,
    subject: `Order ${orderNumber}`,
    text: renderTemplate(template, vars),
    html: `<p>${renderTemplate(template, vars, { html: true })}</p>`,
  });
  return sent.messageId;
};

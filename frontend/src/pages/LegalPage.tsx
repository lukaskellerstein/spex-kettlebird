const PAGES = {
  privacy: {
    title: "Privacy",
    text: [
      "We keep your name, email and address to handle and ship your order.",
      "The store has no customer accounts. Your basket is kept in your own browser.",
    ],
  },
  terms: {
    title: "Terms",
    text: [
      "Prices are in Czech koruna and include VAT. Shipping costs 99 CZK per order.",
      "We ship only within Czechia. An order is accepted once it is paid.",
    ],
  },
  returns: {
    title: "Returns",
    text: [
      "Write to us if you want to return goods or if something arrived damaged.",
      "How long you have and what can be returned must be written here before real sales.",
    ],
  },
};

export function LegalPage({ page }: { page: keyof typeof PAGES }) {
  const { title, text } = PAGES[page];
  return (
    <article>
      <h2>{title}</h2>
      <p className="warning">
        Unchecked draft. Nobody qualified has reviewed this text. It is not a final document.
      </p>
      {text.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
    </article>
  );
}

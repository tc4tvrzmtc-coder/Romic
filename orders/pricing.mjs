const dates = {
  launchStart: Date.parse('2026-10-02T20:45:00+03:00'),
  launchEnd: Date.parse('2026-11-01T00:00:00+02:00'),
  novemberStart: Date.parse('2026-11-03T00:00:00+02:00'),
  novemberEnd: Date.parse('2026-11-09T00:00:00+02:00'),
  blackStart: Date.parse('2026-11-18T00:00:00+02:00'),
  blackEnd: Date.parse('2026-12-01T00:00:00+02:00')
};

export function priceOrder(catalog, ids, code, method, language, now) {
  const black = now >= dates.blackStart && now < dates.blackEnd;
  const november = now >= dates.novemberStart && now < dates.novemberEnd;
  const launch = now >= dates.launchStart && now < dates.launchEnd;
  const manual = code === 'ROMICGIRLS30' ? 30 : code === 'ROMIC2026' && launch ? 20 : 0;
  const percent = Math.max(manual, november ? 25 : black ? 20 : 0);
  const items = [];
  for (const id of new Set(ids)) {
    const [base, color, extra] = id.split(':');
    const product = catalog.find(item => item.id === base);
    const variant = color === undefined ? product?.variants?.[0] : product?.variants?.find(item => item.id === color);
    if (!product || extra !== undefined || (color !== undefined && !variant)) return null;
    const name = variant ? `${product.name} · ${variant[language]}` : product.name;
    const price = Math.round(product.price * 100);
    items.push({ id, name, price, finalPrice: Math.round(price * (100 - percent) / 100) });
  }
  const subtotal = items.reduce((sum, item) => sum + item.price, 0);
  const discounted = items.reduce((sum, item) => sum + item.finalPrice, 0);
  const shipping = method === 'pickup' || (now >= dates.blackStart && discounted > 50000) ? 0 : 3000;
  return { items, subtotal, discount: subtotal - discounted, shipping, total: discounted + shipping };
}

const israelDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric'
});

export function orderDay(now) {
  return israelDate.format(now).replaceAll('/', '');
}

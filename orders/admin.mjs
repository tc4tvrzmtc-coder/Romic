const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
const price = cents => new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS' }).format(cents / 100);
const date = new Intl.DateTimeFormat('he-IL', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Jerusalem' });

function renderOrder(row) {
  const order = JSON.parse(row.data);
  const { details, items } = order;
  const address = ['city', 'street', 'house', 'apartment', 'floor', 'entrance']
    .map((key, index) => details[key] && `${['', '', '', 'דירה ', 'קומה ', 'כניסה '][index]}${details[key]}`)
    .filter(Boolean).join(', ');
  return `<article><header><strong dir="ltr">${escape(row.id)}</strong> · ${row.paid_at ? 'שולמה' : 'ממתינה לתשלום'} · ${price(row.total_cents)}</header>
    <small>${date.format(new Date(row.created_at))}</small>
    <ul>${items.map(item => `<li>${escape(item.name)} · ${price(item.finalPrice)}</li>`).join('')}</ul>
    ${order.discount ? `<p>הנחה ${price(order.discount)}</p>` : ''}
    <p>${order.method === 'delivery' ? `משלוח ${price(order.shipping)} · ${escape(address)}` : 'איסוף עצמי מגבעתיים'}</p>
    <p>${escape(details.fullName)} · <bdi>${escape(details.phone)}</bdi> · <bdi>${escape(details.email)}</bdi></p>
    ${details.deliveryNotes ? `<p>הערות לשליח · ${escape(details.deliveryNotes)}</p>` : ''}
    ${details.extras ? `<p>בקשת תוספת · ${escape(details.extras)}</p>` : ''}
    ${row.paid_at ? `<small>אישור תשלום · ${date.format(new Date(row.paid_at))}</small>` :
      `<form method="post" action="/orders/paid"><button name="id" value="${escape(row.id)}">סמני כשולמה</button></form>`}
  </article>`;
}

export function adminPage(rows, next, search) {
  return `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>הזמנות | ROMIC</title><style>
      body{max-width:48rem;margin:auto;padding:1rem;background:#faf8f4;color:#241c18;font:1rem/1.5 system-ui,sans-serif}
      article{padding:1rem;margin:1rem 0;background:white;border:1px solid #d9d1c8;border-radius:.5rem;overflow-wrap:anywhere}
      p,ul{margin:.5rem 0}button,input{font:inherit;padding:.45rem .7rem;margin:.25rem}
      button{background:#302520;color:white;border:0;border-radius:.25rem;cursor:pointer}a{color:inherit}
    </style><main><h1>הזמנות ROMIC</h1>
      <form action="/orders"><label>מספר הזמנה <input name="id" dir="ltr" inputmode="numeric" pattern="[0-9]{10,}" value="${escape(search)}"></label><button>חיפוש</button> <a href="/orders">כל ההזמנות</a></form>
      ${rows.length ? rows.map(renderOrder).join('') : '<p>אין הזמנות להצגה.</p>'}
      ${next ? `<a href="/orders?before=${encodeURIComponent(next)}">הזמנות קודמות</a>` : ''}
    </main></html>`;
}

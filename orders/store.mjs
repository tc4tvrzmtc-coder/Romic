// A single SQL write allocates the next number and stores the entire order.
export const insertOrder = `
  INSERT INTO orders (id, order_key, request_hash, day, sequence, created_at, total_cents, data)
  SELECT ?1 || printf('%02d', COALESCE(MAX(sequence), 0) + 1),
    ?2, ?3, ?1, COALESCE(MAX(sequence), 0) + 1, ?4, ?5, ?6
  FROM orders WHERE day = ?1
  ON CONFLICT(order_key) DO NOTHING
`;

export const findOrder = 'SELECT id, request_hash, total_cents, paid_at FROM orders WHERE order_key = ?';

# ROMIC orders

## Production deployment

The deployed service at `https://romic-orders.ad-st.chatgpt.site` uses Sites-hosted storage and ChatGPT sign-in. The checkout API is public and accepts requests from the ROMIC storefront. The dashboard and status updates require one of the two approved personal accounts. GitHub Pages uses the production endpoint by default on deployment. Set `ROMIC_ORDER_ENDPOINT` to `disabled` and redeploy if checkout needs to be switched off.

## Alternate Worker deployment

The remaining instructions describe the standalone Cloudflare configuration in this repository.

GitHub Pages continues to serve the storefront. The Worker accepts checkout submissions at `/api/orders`. The private dashboard is at `/orders` and allows Romi to record payments after checking bit. There are no customer notifications. Order details are stored in D1.

## Deploy

1. In the ROMIC-owned Cloudflare account, create a D1 database named `romic-orders` and apply `orders/schema.sql`. Copy `wrangler.example.toml` to `wrangler.toml` and set the database ID.
2. Use the assigned workers.dev hostname to keep the current ROMIC domain and DNS unchanged. Configure a Cloudflare Access self-hosted application for the private dashboard and payment action (`/orders` and `/orders/paid`), leaving `/api/orders` public. Enable Google as an identity provider and allow exactly `romic.brand@gmail.com`. Set `ACCESS_ISSUER` to the team's exact HTTPS URL and `ACCESS_AUDIENCE` to the application audience. Both admin routes must use the same audience.
3. Deploy the Worker from the checkout using `wrangler deploy --config orders/wrangler.toml`. Verify that Romi can sign in and that a different account cannot access either order route, even when opening the URLs directly. Test checkout against a test database before accepting customer orders.
4. Once checkout and admin verification pass, set the GitHub Actions repository variable `ROMIC_ORDER_ENDPOINT` to the Worker HTTPS URL ending in `/api/orders`. Trigger the Pages deployment. This activates the new checkout, FAQs and order disclosures in both languages. Clearing that variable and redeploying restores the previous storefront flow; stored orders remain available in the private dashboard.

Never put credentials in the storefront or commit them. The browser submits product IDs and an expected total. The Worker calculates prices independently and rejects a changed total before storing anything. A repeated request with the same UUID returns the existing order. The daily sequence is allocated in the same SQL statement that inserts the order, using Israel time.

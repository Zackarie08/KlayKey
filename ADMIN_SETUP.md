# Local admin and opening-sale setup

No deployment, Git push, SQL migration, account promotion, or database writes were performed for this feature. The SQL below is for the owner to apply manually. Browser previews use fictional in-memory data and do not demonstrate database integration.

## Apply the database changes yourself

1. Back up the intended database. Confirm its name in your database client.
2. Confirm that you own the existing active account `seangabbyperalta@gmail.com`. If it does not exist, register normally before promoting it. Do not share passwords or add a default password to SQL.
3. Review and run **`server/database/manual/admin-and-promotions.sql` once**. This changes the role enum, adds product alert/version fields, and creates promotion, audit, inventory-history, and order-note tables. MySQL DDL commits implicitly; it is not an all-or-nothing migration. If interrupted, inspect which statements succeeded and run only the remaining statements. Do not blindly rerun the entire file.
4. The final SELECT must return one active `super_admin` for the email above. If the account was absent, run only the final account UPDATE/SELECT after creating it. No password changes are needed.
5. Start/restart your local application with `npm start`, sign in normally, and open **`http://localhost:3000/admin`**. An **Admin dashboard** link also appears under My Account for staff.

This SQL is intentionally outside the automatic `migrations/` folder. Running the application or the existing migration command does not install these admin tables. Until manual installation, the storefront operates without a promotion; admin schema-dependent screens report setup pending. Existing orders, builds, product bindings and passwords are preserved.

## What is included

- Overview: all-time order value excluding cancellations, open orders, customers, inventory alerts, recent orders, and daily totals for the last 30 days. These are order values, not settled-payment accounting.
- Products: search, active/archived filter, create/edit, SKU/slug uniqueness, price, category, descriptions, image paths, compatibility choices, featured visibility and archive/restore. New products have zero stock until an adjustment is recorded.
- Inventory: per-product low-stock thresholds, positive/negative adjustments with reasons, history for admin adjustments, checkout deductions, and cancellation restocking. The balance never goes below zero.
- Categories: create and rename stable IDs. Deletion is deliberately omitted to protect product references.
- Orders: search, status filtering, immutable item/pricing snapshots, shipping/contact details, payment simulation references, internal notes and controlled fulfillment transitions. Delivery: confirmed → processing → ready-to-ship → shipped → completed. Pickup skips shipped. Cancellation is allowed before shipping and restores component stock once. Terminal orders cannot be reopened through this interface.
- Customers: lookup, contact details and latest 50 orders. Admins and Super Admins can assign customer, delivery or admin roles and disable/re-enable those accounts. Neither can change their own access or any Super Admin account, or grant the Super Admin role.
- Support inbox: read contact-form submissions. Sending replies is not implemented.
- Activity log: paginated admin mutation history, actor and change details. There is no API to delete audit entries.
- Opening-sale editor: headline, message, percentage/fixed discount, enable switch, optional UTC start/end, and eligible categories or individually selected products.

## Sale behavior

The manual SQL enables **10% off prebuilt keyboards** initially, with no end date. This eligibility is explicit; the discount is not site-wide. Add or remove categories/products under Admin → Opening sale. Category OR individual product selection qualifies; they never stack. A fixed amount is entered in centavos (100 = ₱1) per unit. Percentage discounts are limited to 1–90%; fixed discounts are capped at the product price.

The floating homepage card can be minimized and reopened. Minimization lasts for the browser session and resets when the promotion revision changes. “Shop eligible items” filters the catalog. Cards/product details show original prices and savings. Catalog price sorting/filtering uses sale prices. Cart and checkout recalculate eligibility/prices on the server; changing browser-submitted totals cannot set the charge. Paid/order snapshots preserve the discount that applied when the order was created.

**Excluded:** custom-builder configurations, assembly fees, shipping, past orders. Buying an eligible part directly can qualify; using that part inside a custom build does not. Starting a sale later requires reloading the homepage; an already-visible card with a near-term expiry is removed at expiry. Prices are always checked again at checkout.

## Security and data handling

Both `/admin` HTML routes and `/api/admin/*` require an active staff account. Roles are read from the database on protected requests, not trusted from the browser or cached in the session. Access changes recheck Super Admin authority inside the transaction. Existing same-origin CSRF checks and login rate limiting are retained. Admin responses use no-store. Inputs are validated server-side, SQL uses bound values, and customer/admin text is HTML-escaped in the UI.

Inventory and order transitions use transactions and row locks. Order status and product/promotion versions reject stale edits. Cancellation and checkout lock inventory in the same order. Staff mutations and their audit records commit together. This is application-level audit protection, not an external tamper-proof audit service.

Product photos can be uploaded directly in the product editor (JPG, PNG or WebP, up to 8 per product). Choose the main photo or remove images before saving. Uploads are decoded, resized to at most 1800px, stripped of metadata and stored as WebP. SVG uploads are rejected. Existing bundled image paths remain supported. Uploading alone does not publish the image on a product: save the product afterward. Removing a photo from a product does not delete its stored file, preserving historical order images. Builder option bindings and component compatibility remain source-controlled because adding a product cannot create a new 3D mesh or material.

## Validation and remaining owner-run checks

Safe, database-free checks:

```powershell
node --test tests/admin-rules.test.js
npm run lint
git diff --check
```

Eight rule tests cover staff authorization, role changes, order transitions, sale eligibility, integer arithmetic, UTC boundaries, promo validation and stock input. Local browser checks use a separate in-memory fixture server, not the real database.

Verified locally: all eight rule tests and JavaScript syntax checks pass. At a 390px viewport, all eight admin sections fit without page overflow (data tables and navigation scroll within their own containers). The fixture preview verified stock adjustment from 3 to 5, promotion save confirmation, homepage card minimize/reopen, and navigation to the eligible-item catalog. No browser console errors were reported during these checks. The secret scan flags only the owner-provided email in this guide and the manual SQL; these are intentional account setup references, not passwords or tokens.

After applying SQL to an isolated development database, verify these real-database flows before deploying:

1. Guest `/admin` redirects to login. A customer receives 403 for admin HTML/API, including direct POST/PUT requests. A forged registration role remains customer. Missing CSRF token rejects writes.
2. Sign in as the designated Super Admin. Grant an existing test account Admin access; verify it can manage the store but cannot grant roles. Revoke it and verify its existing session loses admin access. Self-demotion and removing the last active Super Admin are rejected.
3. Create a product, adjust stock, set its low-stock threshold, archive/restore it, and inspect audit/history. Negative stock and stale product edits must fail. Two competing stock/checkout operations must not oversell.
4. Verify a ₱4,990 eligible item becomes ₱4,491 at 10%; an ineligible product and custom build remain unchanged. Verify mixed carts, sale-only filtering, price sorting, fixed discount greater than price, scheduled start/end and disabled promotions. Checkout must use the current server price, while existing order snapshots stay unchanged.
5. Fulfill a test order; verify invalid transitions fail. Cancel another before shipping and verify stock is restored exactly once. Simultaneous cancellation attempts must not double-restock. Check pickup completion and note history.
6. Review all admin sections and the floating card on desktop and mobile. Verify search, pagination, required fields, stale-edit messages, minimize/reopen and eligible-item navigation.

Do not run the existing full `npm test` against a production database: its commerce tests create/update test records and require a `_dev` database. No full database regression run was performed as part of this task because the owner requested SQL-only database changes.

This remains a demonstration store. Live payment/refund processing, tax/accounting, courier integrations, email delivery, MFA, return/refund workflows and external audit retention are not added by this change. Treat these as separate production-readiness work, not capabilities implied by the dashboard.

## Persistent product image storage

No SQL changes are needed for uploads; the existing product images JSON stores their URLs. Local development uses the ignored uploads/ folder. On Railway, attach a persistent volume to the **web application service**, mounted at /data, and set UPLOAD_DIR=/data/product-images on that same service before deploying. The MySQL service volume does not store web application uploads. The Railway-provided RAILWAY_VOLUME_MOUNT_PATH is also detected automatically when UPLOAD_DIR is absent. Production uploads return an actionable setup message if neither storage setting exists. Hosting request timeouts, available disk and image-processing memory still apply; there is no application file-size or input-pixel cap. Do not point it at an ephemeral application folder. Back up the upload volume along with the database. This filesystem implementation is intended for a single application instance; shared object storage is needed before scaling across independent instances.

The upload endpoint requires an active Admin/Super Admin and the existing CSRF token, limits requests to 20 per minute per IP, streams originals to temporary disk without an application file-size limit and uses generated filenames. Product image files themselves are public so shoppers can see them. Orphaned uploads are retained; automated cleanup is not included.

## Multiple promotions, standard product options and homepage collection

This update is local only. Apply **server/database/manual/multi-promotions.sql** manually once after the existing admin and Christmas setup. Do not rerun previous setup files. Back up first; the ALTER adds display/audience/theme/priority columns and expands promotion IDs to auto-incrementing integers. Existing promotions 1 and 2 are preserved. No SQL was executed by Codex.

Admin → Promotions replaces the separate First purchase / Christmas sidebar entries. Create any number of corner offers or popup events, enable/disable them, choose percentage or fixed peso discounts, dates, preview dates, first-purchase/everyone audience, selected products/categories, custom-build eligibility, featured product, and priority. Existing URLs still open their respective records. The original Christmas event remains a popup for everyone because its dates control the limited releases. Disabling an event archives it operationally; no order history is deleted.

Multiple visible events share a popup event selector and a corner offer selector. They do not create overlapping dialogs/cards. Priority controls display order, not price. Each product or custom build receives only its largest eligible discount; shipping and build assembly remain excluded. First-purchase eligibility is checked per account using prior successfully created orders, including orders subsequently cancelled. Guest invitations do not grant a first-purchase price until sign-in. Every order revalidates its current offers.

Product layout, switch and connection dropdowns come from the same keyboard manifest as the custom builder. Switch families and specific models can both be filtered; Bluetooth, USB-C, 2.4GHz and tri-mode labels match across screens. RGB/no-RGB filters are included. Backend validation rejects unknown freeform values. The manual SQL normalizes known legacy values and lists any remaining unknown values for correction in Admin → Products → Manage; legacy values stay visible until corrected. Adding a catalog product does not add a new 3D builder component.

To select homepage cards: Admin → Products & stock → Manage → **Show in homepage collection** → Save. Only active selected products display, in stable product-ID order. The Homepage filter finds them in admin, and the former three-item limit is removed. Hero artwork and category tiles are still the site's designed content, not product-card selections.

The homepage benefit cards now have individual borders and the sale close control uses a centered SVG X. Lint, focused unit/regression tests and keyboard-asset tests passed. Browser visual checks, manual migration execution and real-MySQL integration/concurrency tests remain pending. Test overlapping events and new/returning account checkout on an isolated database before publishing.

## Input length limits

Apply server/database/manual/input-length-limits.sql manually before publishing this update. It widens SKU/category IDs/phone storage to 50 and short descriptions to 500; existing names, descriptions, and history are not truncated. The category foreign key is recreated after widening both sides; use a maintenance window and stop if any statement fails. No SQL has been run by Codex.

Names, titles, subjects, materials and custom-build names: 50 characters. Product descriptions and short descriptions: 500. Email: 254; street: 180; barangay/city/province and search: 100; delivery notes and promo copy: 500; internal order notes: 2,000; support messages: 3,000. Reason fields retain their existing 255/500 limits. Fixed formats retain their rules: Philippine postal code is four digits and custom color is a six-digit hex code plus #. Numeric/date/select controls use type and range validation instead of text lengths.

Signup hint now says At least 10 characters; the existing 72-character/72-byte bcrypt password ceiling remains enforced. All dynamically rendered text inputs receive a maxlength, and persisted user-facing fields are checked server-side. Overlong existing values are shown for correction instead of silently truncated. Profile delivery addresses now have a separate recipient-name field so users can edit it without altering their account names. Browser and real-database verification remain pending.


## Orders, saved addresses, notifications and delivery roles

The local implementation requires **server/database/manual/orders-delivery-notifications.sql**. It is intentionally outside the automatic migration directory. The code does not apply this SQL. Run it manually on the target database before using this version of the application. Existing admin, promotions and input-length setup must already be present.

1. Back up the target database. Open the MySQL service console and enter the MySQL client using the existing connection procedure.
2. At the mysql prompt, run: `USE klaykey;`
3. Open the SQL file locally and paste its complete contents into the MySQL client once. A local computer path cannot be used with SOURCE in a remote container unless the file has been copied there.
4. Check `SHOW TABLES;` for saved_addresses, order_events, order_notifications and delivery_assignments. Check `SHOW COLUMNS FROM users LIKE 'role';` for delivery, and `SHOW COLUMNS FROM payments LIKE 'status';` for collected-cod.
5. Restart/deploy the updated app yourself after the schema is ready. No deployment or database writes were performed by the coding agent.

The SQL extends roles and payment states, copies existing default address objects into the address book, and adds four tables. It does not remove orders or existing addresses. It is a one-time script, not an automatic startup migration. If execution stops partway, inspect which statements succeeded before continuing: MySQL DDL is not rolled back as one transaction. Do not drop tables or rerun the legacy address import blindly.

### Staff workflow

- Super Admin: Customers & access → open an existing registered account → Edit → Delivery role → Save changes. The rider opens **/delivery**, also linked from their account navigation. Delivery access does not grant admin access.
- Admin: prepare the order and mark Ready to ship. Open Delivery assignment, choose an active rider, add a reason and assign. Orders filters include Needs rider, Assigned, On delivery, Failed attempt and Delivered. Already-shipped orders without an assignment can be adopted into the new workflow.
- Assigned rider: Start delivery → enter recipient name → take/select a proof photo → confirm receipt (and cash collection for COD) → Confirm delivered. A failed attempt requires a reason; the admin arranges retry or reassignment. Riders cannot retry failed attempts independently. Reassignment is blocked while a rider is out delivering.
- Pickup: stays with Admin. Mark collected only after handover and any cash collection. COD collection is recorded on completion; card/GCash retain their existing recorded payment behavior and no payment provider is added.
- Cancellation before shipping still restores stock. Cancelled deliveries disappear from the rider queue and cannot be started.

Proof images use the existing persistent upload volume in **UPLOAD_DIR/.delivery-proofs**. They are not public product image URLs. The proof endpoint checks the order owner, assigned delivery account or admin before serving the image, with private/no-store caching. The mobile file picker requests the rear camera where supported and accepts JPG, PNG or WebP; devices may also offer existing photos. Use HTTPS on deployed devices. If the existing volume is not writable, correct its ownership/mount before testing proof uploads. No new storage service is required.

### Customer workflow

Profile details start read-only, with Edit then Save/Cancel. Save up to three complete addresses and choose a default; checkout requires a valid profile phone and an owned saved address. Signup remains unchanged. Existing orders keep their original address snapshots after profile/address edits. An incomplete legacy address must be edited before checkout.

The navbar bell links to **/account/notifications**, with an unread count refreshed every 30 seconds while the page is visible. Order updates, rider assignment, delivery outcomes and eligible sale/promo announcements appear there. Promo announcements are created when the signed-in customer checks notifications: once per promotion revision and preview/live phase. Read state belongs to each customer. There is no email/SMS delivery. The latest 50 notifications appear in the list; Mark all as read also clears older unread entries.

Existing product, promotion and access forms now begin in view mode with Edit. New-record forms and direct actions such as stock adjustments, status changes, notes and address creation remain actionable. Customer order details include rider information, progress history and authorized proof viewing. Old orders are not given fabricated past activity events.

### Validation

Focused tests (including mocked database transactions, ownership checks, stale updates, address requirements and completion proof requirements) pass. Full MySQL integration and visual/mobile camera testing require a separately prepared development database with this SQL applied; they were not run against the live database. The commerce integration test has been updated for saved-address checkout and fixture cleanup.

Before release, test with a customer, two different delivery accounts and an admin: verify another rider cannot open the assignment/proof; confirm start, failed attempt, retry, photo completion and COD collection; check customer notifications and proof; test pickup separately; test Edit/Cancel and all three addresses on mobile and desktop.


## Five seasonal promotion designs

Admin → Promotions → open an event → Edit → Design now offers Default plus Christmas, Summer, Halloween, New Year and Valentine's. The inline Design preview updates as you change the theme, title, message or discount. It is illustrative and does not publish or activate the promotion. The same theme is applied to the large popup, minimized launcher, or corner offer according to the selected display type. Dates and eligibility continue to be controlled by the existing promotion form. Selecting a seasonal design does not change the sale schedule.

Before saving any of the four new themes, manually run **server/database/manual/seasonal-sale-themes.sql** in the selected store database, after multi-promotions.sql. It expands the existing theme enum and preserves all promotions. The statement is safe to repeat. This file is not an automatic migration and has not been executed by the coding agent.

All seasonal decorations are local inline SVG artwork: Christmas ornaments/pine tree, summer sun/palm tree, Halloween pumpkin/bat, New Year fireworks/confetti, and Valentine's hearts/love letter. No external image host, new runtime dependency or image-generation service is needed. The modal continues to fit its viewport without inner scrolling.


## Support replies and rider assignment notifications

Manually run **server/database/manual/support-replies.sql** once, after orders-delivery-notifications.sql, before using this code version. It adds a nullable verified user ID to contact_messages and creates support_replies. No database changes were executed by the coding agent. The assignment notifications reuse order_notifications and need no further SQL.

Signed-in contact submissions use the authenticated account identity, not a typed email or client-supplied user ID. Admin → Support inbox → Open inquiry shows the original message, reply history and Send reply form. Replies are stored together with customer notifications in one transaction, and a request key prevents duplicate replies on retry. The notification links to Account → Support inquiries, where only the ticket owner can read the conversation. No email is sent.

Existing/guest submissions remain unlinked, even if their email matches an account. Email text alone is not verified ownership; the admin UI explains why in-site replies are unavailable for these records. The customer can submit a new inquiry while signed in. Guest submissions continue to be accepted with this limitation clearly displayed.

Assigning or retrying a delivery sends a notification to the assigned rider linking directly to /delivery?id=ORDER_ID. Reassigning also informs the previous rider, whose notification links to their remaining delivery queue. Existing delivery access checks continue to apply. The bell uses the existing 30-second refresh while visible.

Promotion picker labels now distinguish **Include in discount** (eligible item) from **Feature in popup** (also includes it and selects the primary product showcased in the large popup). These controls serve different purposes and both remain available.

Validation: focused support/notification, fulfillment and audit tests pass using mocked database transactions; lint passes. No real database integration or browser visual test was run for this change.

## Customer cancellation and direct staff access

Customers open My Account → Orders → their order and choose Cancel order. Only Awaiting confirmation and Confirmed orders are eligible. A reason and confirmation are required. Cancellation restores snapshot component stock once, records an internal note, and adds an order timeline entry and owner notification in the same transaction. Preparing orders and later stages require contacting support.

Staff can bookmark `/admin/login` or `/delivery/login` on the application domain (locally, `http://localhost:3000/admin/login` and `http://localhost:3000/delivery/login`). `/admin` and `/delivery` redirect unsigned users to the corresponding sign-in page. Existing Profile workspace links remain. Signing in never grants a role; unauthorized accounts are offered a switch-account action.

No new SQL is required for this update; it uses the existing admin and order/delivery notification tables. Local changes only; deployment remains with the owner.

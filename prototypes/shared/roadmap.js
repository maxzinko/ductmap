// PROTOTYPE sample data for the second round (simple public product map).
// window.DUCTMAP: one product, items (features + bugs) in a few states,
// feature requests with votes, and a changelog. Today is 14 Nov 2026.
window.DUCTMAP = {
  product: {
    name: 'Harbor',
    tagline: 'Invoicing and payments for small agencies',
    url: 'harbor.app',
    accentHue: 250, // suggestion only
  },

  // The default workflow. `id` is stable, `label` is what users see and can rename.
  // `kind` is the fixed meaning behind a status, so renaming never breaks logic.
  // `suggestions` are alternative labels a customise panel can offer.
  statuses: [
    { id: 'backlog',  kind: 'backlog',  label: 'Backlog',     suggestions: ['Considering', 'Ideas', 'Someday', 'Daydreams'] },
    { id: 'planned',  kind: 'planned',  label: 'Planned',     suggestions: ['Up next', 'Next', 'Coming soon', 'Soon™'] },
    { id: 'progress', kind: 'progress', label: 'In progress', suggestions: ['Working on it', 'Now', 'Building', 'Cooking'] },
    { id: 'done',     kind: 'done',     label: 'Shipped',     suggestions: ['Done', 'Live', 'Released', 'Out now'] },
  ],

  types: [
    { id: 'feature', label: 'Feature' },
    { id: 'bug',     label: 'Bug' },
  ],

  // Optional light grouping. Variants may ignore areas entirely.
  areas: [
    { id: 'invoices', label: 'Invoices' },
    { id: 'payments', label: 'Payments' },
    { id: 'reports',  label: 'Reports' },
    { id: 'clients',  label: 'Clients' },
    { id: 'account',  label: 'Account' },
  ],

  // votes: how many people asked for it (merged requests). eta: loose, optional.
  items: [
    // In progress
    { id: 'i1',  type: 'feature', status: 'progress', area: 'invoices', title: 'Recurring invoices',            votes: 88, eta: 'Nov',  updated: '2026-11-12', description: 'Send invoices on a schedule: weekly, monthly or custom. Pause and resume per client.' },
    { id: 'i2',  type: 'feature', status: 'progress', area: 'payments', title: 'Automatic payment reminders',   votes: 91, eta: 'Dec',  updated: '2026-11-10', description: 'Friendly reminders before and after the due date. You choose the tone.' },
    { id: 'i3',  type: 'feature', status: 'progress', area: 'clients',  title: 'Import from FreshBooks',        votes: 57, eta: 'Dec',  updated: '2026-11-08', description: 'Bring over clients, invoices and payment history in one go.' },
    { id: 'i4',  type: 'bug',     status: 'progress', area: 'invoices', title: 'PDF cuts off long line items',  votes: 14, eta: null,   updated: '2026-11-13', description: 'Descriptions longer than three lines get clipped in the exported PDF.' },

    // Planned
    { id: 'i5',  type: 'feature', status: 'planned',  area: 'invoices', title: 'Multi-currency invoices',       votes: 52, eta: 'Q1',   updated: '2026-11-02', description: 'Invoice in 30+ currencies with daily exchange rates.' },
    { id: 'i6',  type: 'feature', status: 'planned',  area: 'payments', title: 'Bank transfers (SEPA, ACH)',    votes: 47, eta: 'Q1',   updated: '2026-10-28', description: 'Lower fees for large invoices, with automatic payment matching.' },
    { id: 'i7',  type: 'feature', status: 'planned',  area: 'invoices', title: 'Turn tracked time into invoices', votes: 64, eta: 'Q1', updated: '2026-10-30', description: 'Pick a project, choose a date range, get line items grouped by rate.' },
    { id: 'i8',  type: 'feature', status: 'planned',  area: 'reports',  title: 'Tax summary export',            votes: 44, eta: 'Q1',   updated: '2026-10-21', description: 'VAT/GST summaries per period, ready to send to your accountant.' },
    { id: 'i9',  type: 'bug',     status: 'planned',  area: 'payments', title: 'Duplicate receipt emails',      votes: 9,  eta: null,   updated: '2026-11-05', description: 'Some clients receive two receipts when paying by card on mobile.' },
    { id: 'i10', type: 'feature', status: 'planned',  area: 'account',  title: 'Audit log',                     votes: 11, eta: 'Q2',   updated: '2026-10-15', description: 'See who changed what, and export it.' },

    // Backlog
    { id: 'i11', type: 'feature', status: 'backlog',  area: 'invoices', title: 'Quotes and estimates',          votes: 19, eta: null,   updated: '2026-09-30', description: 'Send a quote and turn it into an invoice once the client approves.' },
    { id: 'i12', type: 'feature', status: 'backlog',  area: 'payments', title: 'Partial payments',              votes: 23, eta: null,   updated: '2026-09-22', description: 'Accept deposits and instalments with a running balance.' },
    { id: 'i13', type: 'feature', status: 'backlog',  area: 'reports',  title: 'Shareable dashboards',          votes: 8,  eta: null,   updated: '2026-09-10', description: 'Read-only links for partners and investors.' },
    { id: 'i14', type: 'feature', status: 'backlog',  area: 'clients',  title: 'Client portal',                 votes: 36, eta: null,   updated: '2026-10-02', description: 'One page where a client sees all their invoices and pays in one click.' },
    { id: 'i15', type: 'bug',     status: 'backlog',  area: 'reports',  title: 'Chart tooltips overlap on small screens', votes: 3, eta: null, updated: '2026-09-18', description: 'Hovering a bar near the edge pushes the tooltip off-screen.' },
    { id: 'i16', type: 'feature', status: 'backlog',  area: 'account',  title: 'Multiple workspaces',           votes: 14, eta: null,   updated: '2026-08-29', description: 'Switch between businesses without logging out.' },

    // Shipped (shipped = date it went live)
    { id: 'i17', type: 'feature', status: 'done',     area: 'payments', title: 'Card payments with Stripe',     votes: 66, shipped: '2026-11-04', updated: '2026-11-04', description: 'A Pay now button on every invoice. Pass card fees to the client if you like.' },
    { id: 'i18', type: 'feature', status: 'done',     area: 'invoices', title: 'Custom branding',               votes: 35, shipped: '2026-10-21', updated: '2026-10-21', description: 'Your logo, colours and footer on invoices and emails.' },
    { id: 'i19', type: 'bug',     status: 'done',     area: 'invoices', title: 'Wrong due date after editing',  votes: 12, shipped: '2026-10-21', updated: '2026-10-21', description: 'Editing an invoice no longer resets the due date to 14 days.' },
    { id: 'i20', type: 'feature', status: 'done',     area: 'clients',  title: 'Import clients from CSV',       votes: 28, shipped: '2026-10-07', updated: '2026-10-07', description: 'Match columns with a live preview. Duplicates merge by email.' },
    { id: 'i21', type: 'feature', status: 'done',     area: 'account',  title: 'Sign in with Google',           votes: 18, shipped: '2026-09-23', updated: '2026-09-23', description: 'One-click sign in, and an option to require it for your team.' },
    { id: 'i22', type: 'feature', status: 'done',     area: 'reports',  title: 'Revenue by client',             votes: 31, shipped: '2026-09-09', updated: '2026-09-09', description: 'See your top clients and how revenue changes over time.' },
    { id: 'i23', type: 'bug',     status: 'done',     area: 'payments', title: 'Stripe payouts showing twice',  votes: 6,  shipped: '2026-09-09', updated: '2026-09-09', description: 'Payouts no longer appear as duplicates in the payments list.' },
  ],

  // Feature requests from users. `status`: open | review | accepted | declined.
  // `item` links an accepted request to the roadmap item it became.
  requests: [
    { id: 'r1',  title: 'Let clients pay with Apple Pay',            votes: 74, comments: 12, status: 'review',   author: 'Nadia P.',  created: '2026-11-11', description: 'Most of our clients pay from their phone. Apple Pay would make it one tap.' },
    { id: 'r2',  title: 'Dark mode for invoices sent to clients',    votes: 22, comments: 4,  status: 'open',     author: 'Felix W.',  created: '2026-11-09', description: 'The emails look harsh when the client uses dark mode.' },
    { id: 'r3',  title: 'Recurring invoices',                         votes: 88, comments: 31, status: 'accepted', item: 'i1', author: 'Sam O.',  created: '2026-07-02', description: 'We bill retainers every month and do it by hand right now.' },
    { id: 'r4',  title: 'Client portal with all invoices in one place', votes: 36, comments: 9, status: 'accepted', item: 'i14', author: 'Priya K.', created: '2026-08-14', description: 'Clients keep asking us to resend old invoices.' },
    { id: 'r5',  title: 'Zapier integration',                         votes: 41, comments: 7,  status: 'open',     author: 'Leon M.',   created: '2026-10-19', description: 'Create invoices from deals in our CRM.' },
    { id: 'r6',  title: 'Invoice in Polish złoty',                    votes: 17, comments: 3,  status: 'accepted', item: 'i5', author: 'Ola B.',   created: '2026-09-03', description: 'Half our clients are in Poland.' },
    { id: 'r7',  title: 'Hourly rates per team member',              votes: 29, comments: 6,  status: 'review',   author: 'Chris D.',  created: '2026-10-27', description: 'Designers and developers bill at different rates on the same project.' },
    { id: 'r8',  title: 'Export everything to Excel',                votes: 15, comments: 2,  status: 'open',     author: 'Mara T.',   created: '2026-11-01', description: 'Our accountant wants a spreadsheet, not a PDF.' },
    { id: 'r9',  title: 'Crypto payments',                            votes: 6,  comments: 5,  status: 'declined', author: 'Dev R.',    created: '2026-08-21', description: 'Accept USDC for international clients.' },
    { id: 'r10', title: 'Mobile app for sending invoices on the go', votes: 58, comments: 18, status: 'review',   author: 'Inès L.',   created: '2026-09-15', description: 'I finish jobs on site and want to invoice immediately.' },
    { id: 'r11', title: 'Late fee automation',                        votes: 12, comments: 1,  status: 'open',     author: 'Tom H.',    created: '2026-11-06', description: 'Add a fixed fee when an invoice is 14 days overdue.' },
    { id: 'r12', title: 'Custom email sender domain',                 votes: 26, comments: 4,  status: 'open',     author: 'Yuki S.',   created: '2026-10-08', description: 'Send invoices from billing@ourstudio.com instead of Harbor.' },
  ],

  // Changelog entries, newest first. `items` link to shipped roadmap items.
  // `tags`: new | improved | fixed.
  changelog: [
    { id: 'c1', date: '2026-11-04', version: '2.8', title: 'Get paid by card', tags: ['new', 'fixed'], items: ['i17'],
      body: 'Every invoice now has a Pay now button powered by Stripe. You can pass card fees on to your client in Settings → Payments.',
      notes: ['New: card payments on every invoice', 'New: pass card fees to the client', 'Fixed: invoice totals rounding by one cent in rare cases'] },
    { id: 'c2', date: '2026-10-21', version: '2.7', title: 'Make invoices look like yours', tags: ['new', 'fixed'], items: ['i18', 'i19'],
      body: 'Upload your logo, pick your colours and write your own footer. Invoices and emails both pick it up.',
      notes: ['New: logo, colours and footer', 'Fixed: editing an invoice reset the due date'] },
    { id: 'c3', date: '2026-10-07', version: '2.6', title: 'Bring your clients with you', tags: ['new', 'improved'], items: ['i20'],
      body: 'Import clients from a CSV file. Harbor shows a live preview while you match columns and merges duplicates by email.',
      notes: ['New: CSV import with column matching', 'Improved: client search is now instant'] },
    { id: 'c4', date: '2026-09-23', version: '2.5', title: 'Sign in with Google', tags: ['new'], items: ['i21'],
      body: 'One click to sign in. Workspace owners can also require Google sign-in for the whole team.',
      notes: ['New: Google sign-in', 'New: require Google sign-in per workspace'] },
    { id: 'c5', date: '2026-09-09', version: '2.4', title: 'See who your best clients are', tags: ['new', 'fixed'], items: ['i22', 'i23'],
      body: 'A new report shows revenue by client, so you can spot your biggest accounts and how they change month to month.',
      notes: ['New: revenue by client report', 'Fixed: Stripe payouts showing twice'] },
    { id: 'c6', date: '2026-08-26', version: '2.3', title: 'Faster, calmer invoice editor', tags: ['improved'], items: [],
      body: 'The editor loads twice as fast and autosaves as you type. Undo now works across line items.',
      notes: ['Improved: editor loads 2× faster', 'Improved: autosave and undo across line items'] },
  ],
};

// Sends the customer a booking confirmation email once their $50 deposit is paid.
// Runs as a Vercel serverless function at /api/stripe-webhook.
//
// Stripe calls this URL when a Checkout payment completes. To make sure a call
// really came from Stripe, the function looks the event up in Stripe by its ID
// using your secret key, and only trusts what Stripe returns.
//
// Needs these environment variables in Vercel (Production):
//   STRIPE_SECRET_KEY   already set for the deposit checkout
//   GMAIL_USER          info@milwaukeebinco.com
//   GMAIL_APP_PASSWORD  a Google app password for that account (16 letters)

const Stripe = require('stripe');
const nodemailer = require('nodemailer');

const BUSINESS = {
  name: 'Milwaukee Bin Co',
  email: 'info@milwaukeebinco.com',
  phone: '(920) 251-8979',
  site: 'https://www.milwaukeebinco.com',
  replacementFee: '$12'
};

const HANDLED = ['checkout.session.completed', 'checkout.session.async_payment_succeeded'];

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Turns the booking details saved on the Checkout Session into email lines.
function bookingDetails(m, email) {
  const selfPickup = /pick up in Wauwatosa/i.test(m.getting_bins || '');
  const selfReturn = /return in Wauwatosa/i.test(m.returning_bins || '');
  const pickAddress = m.pick_up_address || m.drop_off_address;

  const rows = [['Order', m.order || 'Moving bin rental']];
  if (selfPickup) {
    rows.push(['Get your bins', (m.drop_off_date || 'Date to be confirmed') + ', at our Wauwatosa location. We’ll text you to set a time.']);
  } else {
    rows.push(['Drop-off', (m.drop_off_date || 'Date to be confirmed') + (m.drop_off_address ? ' at ' + m.drop_off_address : '')]);
  }
  if (selfReturn) {
    rows.push(['Return your bins', (m.pick_up_date ? 'By ' + m.pick_up_date : 'At the end of your rental') + ', at our Wauwatosa location. We’ll text you to set a time.']);
  } else {
    rows.push(['Pick-up', (m.pick_up_date || 'Date to be confirmed') + (pickAddress ? ' from ' + pickAddress : '')]);
  }
  if (m.rental_weeks) rows.push(['Rental length', m.rental_weeks + ' weeks']);
  if (m.promo_code) rows.push(['Promo code', m.promo_code + ' (discount included in the total below)']);
  rows.push(['Deposit paid', '$50 (refundable)']);
  if (m.rental_total) rows.push(['Rest of your rental', m.rental_total + ' plus sales tax, charged to the card you used the day before drop-off. We’ll email you a receipt.']);

  return { rows, selfReturn, name: (m.name || '').split(' ')[0] || 'there', to: email };
}

function buildEmail(d) {
  const notes = [
    d.selfReturn
      ? 'Bring the empty bins back to Wauwatosa by your return date. No need to clean them, just empty.'
      : 'On pick-up day, stack the empty bins somewhere we can reach them, like a porch, garage or lobby, and text us when they’re ready. You don’t need to be home or clean them.',
    'Need more time? Add a week anytime before pick-up for $1 per bin.',
    'Your $50 deposit is refunded after pick-up. Bins damaged beyond normal moving wear carry a ' + BUSINESS.replacementFee + ' replacement charge each.',
    'Keep each bin to about 50 pounds, and put heavy items like books in the 17 gallon bins.'
  ];

  const text = [
    'Hi ' + d.name + ',',
    '',
    'Thanks for booking with ' + BUSINESS.name + '! Your deposit is in and your bins and dates are reserved.',
    '',
    ...d.rows.map(r => r[0] + ': ' + r[1]),
    '',
    'Good to know:',
    ...notes.map(n => '- ' + n),
    '',
    'Questions or changes? Call or text ' + BUSINESS.phone + ' or reply to this email.',
    '',
    BUSINESS.name,
    BUSINESS.site
  ].join('\n');

  const rowHtml = d.rows.map(r =>
    '<tr><td style="padding:10px 0;color:#4A4D52;vertical-align:top;width:42%;border-bottom:1px solid #E4E5E1">' + esc(r[0]) +
    '</td><td style="padding:10px 0;font-weight:700;color:#1F2023;border-bottom:1px solid #E4E5E1">' + esc(r[1]) + '</td></tr>'
  ).join('');

  const html =
    '<div style="background:#EDEEEA;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">' +
    '<div style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden">' +
    '<div style="background:#1F2023;padding:20px 24px;color:#FFFFFF;font-size:20px;font-weight:800">' +
    '<span style="display:inline-block;width:22px;height:6px;background:#F2B705;border-radius:2px;vertical-align:middle;margin-right:10px"></span>' +
    esc(BUSINESS.name) + '</div>' +
    '<div style="padding:24px">' +
    '<h1 style="margin:0 0 8px;font-size:26px;color:#1F2023">You’re booked!</h1>' +
    '<p style="margin:0 0 20px;color:#4A4D52;font-size:16px;line-height:1.5">Hi ' + esc(d.name) +
    ', thanks for booking with us. Your deposit is in and your bins and dates are reserved.</p>' +
    '<table role="presentation" style="width:100%;border-collapse:collapse;font-size:15px;line-height:1.45">' + rowHtml + '</table>' +
    '<h2 style="margin:24px 0 8px;font-size:17px;color:#1F2023">Good to know</h2>' +
    '<ul style="margin:0;padding-left:20px;color:#4A4D52;font-size:15px;line-height:1.55">' +
    notes.map(n => '<li style="margin-bottom:6px">' + esc(n) + '</li>').join('') + '</ul>' +
    '<div style="margin-top:24px;padding:16px;background:#FFF6D6;border-radius:8px;color:#1F2023;font-size:15px;line-height:1.5">' +
    'Questions or changes? Call or text <strong>' + esc(BUSINESS.phone) + '</strong> or just reply to this email.</div>' +
    '</div></div>' +
    '<p style="text-align:center;color:#4A4D52;font-size:12px;margin:16px 0 0">' + esc(BUSINESS.name) +
    ' &middot; Wauwatosa, WI &middot; <a href="' + BUSINESS.site + '" style="color:#4A4D52">milwaukeebinco.com</a></p></div>';

  return { text, html };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!process.env.STRIPE_SECRET_KEY) return res.status(500).json({ error: 'Stripe is not configured.' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  const eventId = body && typeof body.id === 'string' && /^evt_[A-Za-z0-9]+$/.test(body.id) ? body.id : null;
  if (!eventId) return res.status(400).json({ error: 'Missing event.' });

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

  let event;
  try {
    event = await stripe.events.retrieve(eventId); // proves the event is real
  } catch (err) {
    return res.status(400).json({ error: 'Unknown event.' });
  }
  if (!HANDLED.includes(event.type)) return res.status(200).json({ received: true, ignored: event.type });

  const session = event.data.object;
  if (session.mode !== 'payment' || session.payment_status !== 'paid' || !session.payment_intent) {
    return res.status(200).json({ received: true, skipped: 'not paid yet' });
  }

  const email = (session.customer_details && session.customer_details.email) || session.customer_email;
  if (!email) return res.status(200).json({ received: true, skipped: 'no email' });

  const piId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent.id;
  const pi = await stripe.paymentIntents.retrieve(piId);

  // Make the card they just used the default for invoices, so the rental balance
  // can be charged to it the day before drop-off. Safe to repeat.
  const customerId = typeof session.customer === 'string' ? session.customer : session.customer && session.customer.id;
  const pmId = typeof pi.payment_method === 'string' ? pi.payment_method : pi.payment_method && pi.payment_method.id;
  if (customerId && pmId && pi.setup_future_usage) {
    try {
      await stripe.customers.update(customerId, { invoice_settings: { default_payment_method: pmId } });
    } catch (err) {
      console.error('Could not set default card:', err && err.message);
    }
  }

  // Stripe can send the same event more than once; only email the customer one time.
  if (pi.metadata && pi.metadata.confirmation_email_sent) {
    return res.status(200).json({ received: true, skipped: 'already sent' });
  }

  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    console.error('Confirmation email not sent: GMAIL_USER or GMAIL_APP_PASSWORD is missing.');
    return res.status(500).json({ error: 'Email is not configured.' }); // Stripe will retry later
  }

  const details = bookingDetails(session.metadata || {}, email);
  const message = buildEmail(details);

  try {
    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }
    });
    await transporter.sendMail({
      from: '"' + BUSINESS.name + '" <' + process.env.GMAIL_USER + '>',
      to: email,
      bcc: process.env.GMAIL_USER, // you get a copy of every confirmation
      replyTo: BUSINESS.email,
      subject: 'You’re booked! ' + (session.metadata && session.metadata.order ? session.metadata.order : 'Your bin rental') +
        (session.metadata && session.metadata.drop_off_date ? ', ' + session.metadata.drop_off_date : ''),
      text: message.text,
      html: message.html
    });
  } catch (err) {
    console.error('Confirmation email failed:', err && err.message);
    return res.status(500).json({ error: 'Email failed.' }); // Stripe will retry later
  }

  await stripe.paymentIntents.update(piId, {
    metadata: { confirmation_email_sent: new Date().toISOString() }
  });

  return res.status(200).json({ received: true, emailed: true });
};

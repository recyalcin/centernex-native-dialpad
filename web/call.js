/* Click-to-call handler for Zoho CRM custom buttons:
 *   https://<dialpad-domain>/call.html?account=acme&number=${Contacts.Mobile}&name=${Contacts.Full Name}
 *
 * The number is written into the dialpad, ready to call; add &autocall=1 to the URL to start the call at once.
 * If a dialpad tab/window is already open in this browser, the number is handed to it and this tab
 * closes. Otherwise this tab turns into the dialpad.
 * An open dialpad signed in to a different account refuses the call, so a customer's number is never
 * dialled through another customer's line.
 */
(() => {
  'use strict';
  const q = new URLSearchParams(location.search);
  const number = (q.get('number') || '').trim();
  const name = (q.get('name') || '').trim();
  const account = (q.get('account') || '').trim().toLowerCase();
  const autocall = q.get('autocall') === '1';
  const $ = id => document.getElementById(id);

  if (!number || !/\d/.test(number)) {
    $('title').textContent = 'No phone number';
    $('text').textContent = 'This record has no phone number in the field the button uses.';
    return;
  }

  const becomeDialpad = () => {
    const p = new URLSearchParams({ number });
    if (autocall) p.set('autocall', '1');
    if (name) p.set('name', name);
    if (account) p.set('account', account);
    location.replace(`/?${p}`);
  };

  if (!('BroadcastChannel' in window)) { becomeDialpad(); return; }

  const reqId = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const channel = new BroadcastChannel('centernex-dialpad');
  let handled = false;

  channel.onmessage = e => {
    const m = e.data || {};
    if (m.reqId !== reqId || handled) return;
    if (m.type === 'dial-ack') {
      handled = true;
      channel.close();
      $('title').textContent = autocall ? `Calling ${name || number}` : `${name || number} is in the dialpad`;
      $('text').textContent = autocall
        ? 'The call was sent to your open dialpad window. You can close this tab.'
        : 'The number was written into your open dialpad window. Press Call there. You can close this tab.';
      setTimeout(() => window.close(), 1200);
    } else if (m.type === 'dial-nack') {
      handled = true;
      channel.close();
      $('title').textContent = 'Different account';
      $('text').textContent = `Your open dialpad is signed in to account "${m.account}", but this record belongs to "${account}". ` +
        'Sign out there and sign in to this account, or use the dialpad from this customer\'s CRM.';
    }
  };
  channel.postMessage({ type: 'dial', reqId, number, name, account, autocall });

  setTimeout(() => {
    if (handled) return;
    channel.close();
    becomeDialpad();
  }, 900);
})();

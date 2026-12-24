// The mailbox the app writes from, and what a client is told when a care executive is assigned.
export default function MessageSettings({ data, save }) {
  const tag = ready => ready ? <span className="admin-tag" data-status="Active">Connected</span> : <span className="admin-tag">Not set up</span>;
  return <>
    <form className="admin-panel admin-editor" onSubmit={event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      void save("client-messages", "PATCH", { mail: { address: values.address, password: values.password } }, "Mailbox saved.");
    }}>
      <h2>Office mailbox on Titan {tag(data.mailReady)}</h2>
      <p>Each person writes from their own mailbox, set on their account under Staff. This one sends alerts to the office, and client email for people without their own.
        In Titan, turn on access for other apps first. The password is kept on the server and never shown again.</p>
      <div className="admin-editor-fields">
        <label>Mailbox address<input name="address" type="email" defaultValue={data.mail.address} maxLength={254} placeholder="care@ovirascience.com" autoComplete="off" /></label>
        <label>Mailbox password<input name="password" type="password" maxLength={200} autoComplete="new-password" placeholder={data.mail.hasPassword ? "Saved. Leave blank to keep it." : "Password or app password"} /></label>
      </div>
      <button type="submit" className="admin-button primary">Save mailbox</button>
    </form>

    <form className="admin-panel admin-editor" onSubmit={event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      void save("client-messages", "PATCH", { assignment: { ...values, enabled: values.enabled === "on" } }, "Assignment message saved.");
    }}>
      <h2>Message when a client is assigned</h2>
      <p>Tells the client which care executive will look after them. The executive gets an alert in Ovira Work at the same moment. The client's message goes by every channel you fill in below. Write {"{client}"}, {"{executive}"}, {"{number}"} (the executive's SIM) or {"{reference}"}. Keep it neutral: other people may see the client's phone.</p>
      <label className="admin-checkbox"><input type="checkbox" name="enabled" defaultChecked={data.assignment.enabled} /> Send it automatically</label>
      <div className="admin-editor-fields">
        <label>WhatsApp template name<input name="whatsappTemplate" defaultValue={data.assignment.whatsappTemplate} maxLength={120} placeholder="contact_person" />
          <small>An approved template with {"{{1}}"} = client, {"{{2}}"} = executive, {"{{3}}"} = the executive's number.</small></label>
        <label>Email subject<input name="emailSubject" defaultValue={data.assignment.emailSubject} maxLength={200} /></label>
      </div>
      <label>SMS, sent from the executive's company phone<textarea name="smsText" rows={3} defaultValue={data.assignment.smsText} maxLength={600} /></label>
      <label>Email text<textarea name="emailBody" rows={6} defaultValue={data.assignment.emailBody} maxLength={3000} /></label>
      <button type="submit" className="admin-button primary">Save assignment message</button>
    </form>
  </>;
}

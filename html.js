// html`...`: everything put into the text is made safe, unless it is html itself
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

class Html {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}
const show = (value) => {
  if (value instanceof Html) return value.text;
  if (Array.isArray(value)) return value.map(show).join('');
  return value === null || value === undefined || value === false ? '' : String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);
};
const html = (parts, ...values) => new Html(parts.map((part, i) => part + (i < values.length ? show(values[i]) : '')).join(''));

module.exports = html;

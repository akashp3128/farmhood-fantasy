// Exercise the real renderer and mounted listeners without a browser dependency.
// HTML fragments are retained as text; chart nodes and controls use real children.
class Element {
  constructor(tag, document) {
    Object.assign(this, {tagName: tag.toUpperCase(), document, children: [], dataset: {}, attributes: {}, listeners: {}, _text: '', _html: '', open: false});
    this.style = {setProperty(name, value) { this[name] = String(value); }, getPropertyValue(name) { return this[name] || ''; }};
    this.classList = {
      contains: name => (this.className || '').split(' ').includes(name),
      toggle: (name,on) => { if(on)this.classList.add(name);else this.className=(this.className||'').split(' ').filter(c=>c!==name).join(' '); },
      add: (...names) => { this.className = [...new Set([...(this.className || '').split(/\s+/).filter(Boolean), ...names])].join(' '); }};
  }
  clear() { this.children.forEach(child => { child.parentNode = null; }); this.children = []; this._text = ''; this._html = ''; }
  set textContent(value) { this.clear(); this._text = String(value); }
  get textContent() { return this._text + this._html.replace(/<[^>]*>/g, '') + this.children.map(child => child.textContent).join(''); }
  set innerHTML(value) { this.clear(); this._html = String(value); }
  get innerHTML() { return this._html; }
  get isConnected() { return this.document.body && this.document.body.contains(this); }
  get lastElementChild() { return this.children.at(-1); }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  replaceWith(child) {
    if (!this.parentNode) return;
    const parent = this.parentNode;
    parent.children[parent.children.indexOf(this)] = child;
    child.parentNode = parent;
    this.parentNode = null;
  }
  replaceChildren(...children) { this.clear(); this.append(...children); }
  prepend(...children) {
    for (const child of children) { child.remove(); child.parentNode = this; }
    this.children.unshift(...children);
  }
  appendChild(child) { child.remove(); child.parentNode = this; this.children.push(child); return child; }
  append(...children) { children.forEach(child => this.appendChild(child)); }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name === 'class') this.className = String(value);
    if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = String(value);
  }
  getAttribute(name) {
    if (name.startsWith('data-')) return this.dataset[name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] ?? null;
    return this.attributes[name] ?? this[name] ?? null;
  }
  addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
  removeEventListener(type, listener) { this.listeners[type] = (this.listeners[type] || []).filter(item => item !== listener); }
  removeChild(child) { this.children = this.children.filter(item => item !== child); child.parentNode = null; return child; }
  scrollIntoView(options) { this.scrollOptions = options; }
  getBoundingClientRect() { return {width: this.clientWidth || 800, height: 460}; }
  async emit(type, event = {}) { await Promise.all((this.listeners[type] || []).map(listener => listener({target: this, preventDefault() {}, ...event}))); }
  async click() { if (!this.disabled) await this.emit('click'); }
  focus() { this.document.activeElement = this; }
  contains(element) { return element === this || this.children.some(child => child.contains(element)); }
  matches(selector) {
    if (selector.includes(',')) return selector.split(',').some(part => this.matches(part.trim()));
    const match = selector.match(/^([a-z][\w-]*)?((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/i);
    if (!match) throw Error('Unsupported renderer test selector: ' + selector);
    return (!match[1] || this.tagName === match[1].toUpperCase()) &&
      (!match[2] || match[2].slice(1).split('.').every(name => (this.className || '').split(/\s+/).includes(name))) &&
      (!match[3] || (match[4] == null ? this.getAttribute(match[3]) != null : this.getAttribute(match[3]) === match[4]));
  }
  closest(selector) { return this.matches(selector) ? this : this.parentNode ? this.parentNode.closest(selector) : null; }
  querySelectorAll(selector) {
    if (selector === ':scope>summary') return this.children.filter(child => child.tagName === 'SUMMARY');
    return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

module.exports = {Element};

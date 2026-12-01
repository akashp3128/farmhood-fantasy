// Minimal deterministic DOM for the shipped static-site entry points.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
class Element{
 constructor(tag,document){Object.assign(this,{tagName:tag.toUpperCase(),document,ownerDocument:document,children:[],dataset:{},attributes:{},listeners:{},style:{},className:'',_text:'',_html:'',open:false,isConnected:true});this.classList={add:(...names)=>{this.className=[...new Set([...this.className.split(/\s+/).filter(Boolean),...names])].join(' ');},toggle:(name,on)=>{const all=new Set(this.className.split(/\s+/).filter(Boolean));if(on===undefined)on=!all.has(name);if(on)all.add(name);else all.delete(name);this.className=[...all].join(' ');return on;}};}
 set textContent(value){this._text=String(value);this._html='';this.children=[];}get textContent(){return this._text+this._html.replace(/<[^>]*>/g,'')+this.children.map(child=>child.textContent).join('');}
 set innerHTML(value){this._html=String(value);this._text='';this.children=[];}get innerHTML(){return this._html;}
 appendChild(child){child.parentNode=this;this.children.push(child);return child;}append(...children){children.forEach(child=>this.appendChild(child));}
 insertBefore(child,before){const index=this.children.indexOf(before);if(index<0)return this.appendChild(child);child.parentNode=this;this.children.splice(index,0,child);return child;}
 setAttribute(key,value){this.attributes[key]=String(value);if(key==='class')this.className=String(value);if(key.startsWith('data-'))this.dataset[key.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=String(value);}
 getAttribute(key){if(key.startsWith('data-'))return this.dataset[key.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]??null;return this.attributes[key]??null;}
 addEventListener(type,handler){(this.listeners[type]||=[]).push(handler);}removeEventListener(type,handler){this.listeners[type]=(this.listeners[type]||[]).filter(item=>item!==handler);}
 async emit(type){await Promise.all((this.listeners[type]||[]).map(handler=>handler({target:this,preventDefault(){}})));}async click(){if(!this.disabled)await this.emit('click');}
 focus(){this.document.activeElement=this;}contains(target){return target===this||this.children.some(child=>child.contains(target));}
 remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(child=>child!==this);}
 matches(selector){if(selector.includes(','))return selector.split(',').some(item=>this.matches(item.trim()));const m=selector.match(/^([a-z][\w-]*)?((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/i);if(!m)throw Error('Unsupported test selector '+selector);return(!m[1]||this.tagName===m[1].toUpperCase())&&(!m[2]||m[2].slice(1).split('.').every(cls=>this.className.split(/\s+/).includes(cls)))&&(!m[3]||(m[4]!=null?this.getAttribute(m[3])===m[4]:this.getAttribute(m[3])!=null));}
 querySelectorAll(selector){if(selector===':scope>summary')return this.children.filter(child=>child.tagName==='SUMMARY');return this.children.flatMap(child=>[...(child.matches(selector)?[child]:[]),...child.querySelectorAll(selector)]);}querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
 closest(selector){return this.matches(selector)?this:this.parentNode?this.parentNode.closest(selector):null;}
 set value(value){this._value=String(value);}get value(){if(this._value!=null)return this._value;const options=this.querySelectorAll('option');return(options.find(item=>item.selected)||options[0]||{})._value||'';}
}
function harness(files,league={}){
 const document={activeElement:null,hidden:false};document.createElement=tag=>new Element(tag,document);document.createTextNode=text=>{const el=document.createElement('text');el.textContent=text;return el;};document.body=document.createElement('body');document.app=document.createElement('main');document.app.id='app';document.body.appendChild(document.app);document.querySelector=selector=>selector==='#app'?document.app:document.body.querySelector(selector);document.getElementById=id=>id==='app'?document.app:null;
 const intervals=[],context={document,LEAGUE:league,URL,URLSearchParams,Intl,Date,AbortController,setTimeout,clearTimeout,setInterval:handler=>{intervals.push(handler);return intervals.length;},clearInterval(){},addEventListener(){},location:new URL('https://example.test/matchups.html')};context.window=context;context.history={replaceState(_state,_title,url){context.location=new URL(url,context.location);}};
 for(const file of files)vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../assets',file),'utf8'),context,{filename:file});
 return{context,document,host:document.app,intervals};
}
const settle=async()=>{for(let i=0;i<7;i++)await new Promise(resolve=>setImmediate(resolve));};
module.exports={Element,harness,settle};

import { sourceHelp } from '../assets/sourceHelp';

/** Render with the bundled help viewer's Markdown parser. A memo can come from an
 * untrusted backup. Rebuild allowed formatting in an inert template, without raw HTML,
 * scripts, CSS, handlers, forms, embedded pages or access to local files. */
export function memoPreview(content: string, dark: boolean) {
  const literal = JSON.stringify(content)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'; script-src 'nonce-memo'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${sourceHelp.css}
body.markdown-body{margin:0;padding:8px 0;font:16px/1.5 -apple-system,sans-serif;background:transparent;color:${dark ? '#eee' : '#222'};overflow-wrap:anywhere}
.markdown-body img{max-width:100%;height:auto}.markdown-body table{overflow:auto}
</style></head><body class="markdown-body"><main></main>
<script nonce="memo">${sourceHelp.marked}</script>
<script nonce="memo">
const text=${literal},target=document.querySelector('main');
try {
 const template=document.createElement('template');
 template.innerHTML=marked.parse(text);
 const tags=new Set('p br strong em s del hr h1 h2 h3 h4 h5 h6 blockquote code pre ul ol li table thead tbody th tr td img a'.split(' '));
 function append(parent,node) {
   if(node.nodeType===3){parent.appendChild(document.createTextNode(node.data));return;}
   const tag=node.localName;
   if(!tags.has(tag))return;
   const element=document.createElement(tag);
   if(tag==='img'||tag==='a'){
     const key=tag==='img'?'src':'href', uri=node.getAttribute(key)||'';
     if(/^https?:[/][/]/i.test(uri)||(tag==='img'&&/^data:image[/](png|gif|jpeg|webp);base64,/i.test(uri)))element.setAttribute(key,uri);
     if(tag==='img')element.alt=node.getAttribute('alt')||'';
   }
   for(const child of node.childNodes)append(element,child);
   parent.appendChild(element);
 }
 for(const child of template.content.childNodes)append(target,child);
} catch(e){target.textContent=text;}
</script></body></html>`;
}

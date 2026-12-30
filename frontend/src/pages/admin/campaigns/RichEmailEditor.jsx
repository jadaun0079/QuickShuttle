import { useEffect, useRef, useState } from 'react';
import Quill from 'quill';
import { Undo2, Redo2, Eye, Code2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import 'quill/dist/quill.snow.css';
import './editor.css';
export function emailHtml(quill) {
  const document = new DOMParser().parseFromString(quill.getSemanticHTML(), 'text/html');
  const alignments = { 'ql-align-center': 'center', 'ql-align-right': 'right', 'ql-align-justify': 'justify' };
  for (const element of document.body.querySelectorAll('[class]')) {
    for (const name of element.classList) {
      if (alignments[name]) element.style.textAlign = alignments[name];
      if (name === 'ql-font-serif') element.style.fontFamily = 'Georgia, serif';
      if (name === 'ql-font-monospace') element.style.fontFamily = 'monospace';
      if (name === 'ql-size-small') element.style.fontSize = '12px';
      if (name === 'ql-size-large') element.style.fontSize = '20px';
      if (name === 'ql-size-huge') element.style.fontSize = '28px';
      const indent = name.match(/^ql-indent-(\d+)$/); if (indent) element.style.paddingLeft = `${Number(indent[1]) * 24}px`;
    }
    element.removeAttribute('class');
  }
  return document.body.innerHTML;
}
export default function RichEmailEditor({ value, onChange }) {
  const host = useRef(null), editor = useRef(null), callback = useRef(onChange), last = useRef('');
  callback.current = onChange;
  const [preview, setPreview] = useState(false), [source, setSource] = useState(false), [draft, setDraft] = useState('');
  useEffect(() => {
    const container = host.current, child = document.createElement('div'); container.append(child);
    const quill = new Quill(child, { theme: 'snow', placeholder: 'Write a clear message for your passengers…',
      modules: { toolbar: [[{ font: [] }, { size: ['small', false, 'large', 'huge'] }], [{ header: [1, 2, 3, false] }], ['bold', 'italic', 'underline', 'strike'], [{ color: [] }, { background: [] }], [{ list: 'ordered' }, { list: 'bullet' }], [{ indent: '-1' }, { indent: '+1' }], [{ align: [] }], ['blockquote', 'code-block'], ['link', 'image'], ['clean']], history: { userOnly: true } } });
    editor.current = quill;
    quill.root.setAttribute('aria-label', 'Email message');
    quill.root.setAttribute('role', 'textbox'); quill.root.setAttribute('aria-multiline', 'true');
    quill.getModule('toolbar').addHandler('image', () => {
      const url = window.prompt('Enter an HTTPS image URL');
      if (!url) return;
      try { const parsed = new URL(url); if (parsed.protocol !== 'https:') return; const range = quill.getSelection(true); quill.insertEmbed(range.index, 'image', parsed.href, 'user'); } catch { window.alert('Enter a valid HTTPS image URL.'); }
    });
    const update = () => { last.current = emailHtml(quill); callback.current(last.current); };
    quill.on('text-change', update);
    return () => { quill.off('text-change', update); editor.current = null; container.replaceChildren(); };
  }, []);
  useEffect(() => {
    if (editor.current && value !== last.current) {
      editor.current.clipboard.dangerouslyPasteHTML(value || '', 'silent'); last.current = value || ''; editor.current.history.clear();
    }
  }, [value]);
  return <div className="campaign-editor overflow-hidden rounded-xl border bg-card">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2"><div className="flex items-center gap-1"><Button aria-label="Undo" type="button" variant="ghost" size="icon-sm" onClick={() => editor.current?.history.undo()}><Undo2 /></Button><Button aria-label="Redo" type="button" variant="ghost" size="icon-sm" onClick={() => editor.current?.history.redo()}><Redo2 /></Button><span className="ml-2 text-xs text-muted-foreground">Use {'{{firstName}}'}, {'{{name}}'} or {'{{email}}'}</span></div><div className="flex gap-1"><Button type="button" variant="ghost" size="sm" onClick={() => { setDraft(value); setSource(true); }}><Code2 />HTML</Button><Button type="button" variant="outline" size="sm" onClick={() => setPreview(true)}><Eye />Preview</Button></div></div>
    <div ref={host} />
    {preview && <Dialog open onOpenChange={setPreview}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>Email preview</DialogTitle><DialogDescription>Message preview; the unsubscribe footer is added automatically when sent.</DialogDescription></DialogHeader><iframe title="Email preview" sandbox="" referrerPolicy="no-referrer" className="h-[60dvh] w-full rounded-xl border bg-white" srcDoc={`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body>${value}</body></html>`} /></DialogContent></Dialog>}
    {source && <Dialog open onOpenChange={setSource}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>Edit email HTML</DialogTitle><DialogDescription>Paste your email layout. Unsafe HTML is removed on save.</DialogDescription></DialogHeader><textarea aria-label="Email HTML" className="h-[50dvh] w-full rounded-xl border bg-background p-4 font-mono text-xs" value={draft} onChange={(event) => setDraft(event.target.value)} /><Button type="button" onClick={() => { onChange(draft); setSource(false); }}>Apply HTML</Button></DialogContent></Dialog>}
  </div>;
}

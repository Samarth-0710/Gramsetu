import { pageOne, bank, previewPdf } from './pdf.js';
import { renderApplication } from './documents.js';
import { familyFields, landFields, isSensitive, mask } from './schema.js';

export function anchor(id) {
  const one = { dob:[225,349,142], address:[108,476,490], familyCount:[102,640,235], landCount:[102,978,190] };
  const two = { accountAgain:bank.account, salutation:[321,471,514], relationship:[195,494,570],
    declareDate:[132,878,280], declarePlace:[135,901,278], consent:[94,809,740] };
  if (id in pageOne || id in one) return [0, ...(pageOne[id] || one[id])];
  if (id in bank || id in two) return [1, ...(bank[id] || two[id])];
  if (/^ex[1-6]$/.test(id)) return [1,812,[227,271,295,317,362,406][Number(id.slice(2))-1],40];
  const [group, row, column] = id.split('.');
  const family = group === 'family';
  const index = (family ? familyFields : landFields).findIndex(f => f.id === column);
  const xs = family ? [100,344,440,555,686,837] : [141,312,438,512,595,726,837];
  if (+row >= 4) return [0,103, family ? 713 : 1050,390];
  return [0,xs[index]+5,(family ? 641 : 978)+18*Number(row),xs[index+1]-xs[index]-8];
}

export function createPaper(host, edit) {
  const viewport = document.createElement('div');
  viewport.className = 'paper-scroll';
  const sheets = document.createElement('div');
  viewport.append(sheets);
  const tools = document.createElement('div');
  tools.className = 'zoom-tools';
  let zoom = 100, lastKey, previous, revision = 0, state, painted={};
  for (const [text, delta] of [['−',-25],['Fit width',0],['+',25]]) {
    const b = document.createElement('button');
    b.textContent = text;
    b.onclick = () => {
      zoom = delta ? Math.max(75, Math.min(225, zoom+delta)) : 100;
      sheets.style.width = zoom+'%';
      tools.dataset.zoom = zoom+'%';
      paint(true);
    };
    tools.append(b);
  }
  tools.dataset.zoom = '100%';
  host.append(tools,viewport);
  function paint(scroll) {
    if (!state) return;
    const {fields, current, draft,values} = state;
    sheets.querySelectorAll('.blank').forEach(n=>n.remove());
    for (const f of fields) {
      const [page,x,y,w] = anchor(f.id);
      const sheet = sheets.children[page];
      if (!sheet) continue;
      const selected = current?.id === f.id;
      const b = document.createElement('button');
      b.className = 'blank'+(selected?' selected':'');
      b.dataset.field = f.id;
      b.setAttribute('aria-label','Edit '+f.en);
      Object.assign(b.style,{left:x/922.64*100+'%',top:(y-15)/1305.1*100+'%',width:w/922.64*100+'%'});
      b.onclick = () => edit(f);
      if(!selected && values[f.id] && values[f.id]!==painted[f.id] &&
          !['landCount','familyCount','accountAgain','consent'].includes(f.id) && !/^(land|family)\.([4-9]|\d{2,})\./.test(f.id)) {
        b.textContent=isSensitive(f)?mask(values[f.id]):values[f.id];
        b.style.background='white';
      }
      sheet.append(b);
      if (selected) {
        b.textContent = isSensitive(f) ? mask(draft) : draft;
        if (scroll) {
          const box=b.getBoundingClientRect(),frame=viewport.getBoundingClientRect();
          viewport.scrollBy({top:box.top-frame.top-frame.height*.44,left:Math.max(0,box.right-frame.right)+Math.min(0,box.left-frame.left)});
        }
      }
    }
  }
  return async function update(template, values, fields, current, draft, lang, photoDataUrl = '') {
    state = {fields,current,draft,lang,values};
    const scroll = current?.id !== previous;
    previous = current?.id;
    host.hidden = !template;
    if (!template) { revision++; lastKey=undefined; painted={}; sheets.replaceChildren(); return; }
    paint(scroll);
    const key = `${JSON.stringify(values)}|${photoDataUrl || ''}`;
    if (key === lastKey) return;
    lastKey = key;
    const token = ++revision;
    const snapshot={...values};
    try {
      const bytes=(Object.keys(snapshot).length || photoDataUrl) ? await previewPdf(template,snapshot,photoDataUrl) : template;
      if(token!==revision)return;
      const canvases = await renderApplication(bytes);
      if (token !== revision) return;
      painted=snapshot;
      const initial = !sheets.childElementCount;
      sheets.replaceChildren(...canvases.map(canvas=>{
        const sheet=document.createElement('div');
        sheet.className='paper-sheet';
        sheet.append(canvas);
        return sheet;
      }));
      paint(initial || scroll);
    } catch {
      if (token === revision) { lastKey=undefined; tools.dataset.zoom='Preview unavailable · retry by editing a field'; }
    }
  };
}

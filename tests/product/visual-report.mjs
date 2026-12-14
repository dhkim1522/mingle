import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Relative files keep the downloadable review self-contained without copying PNGs into the HTML.
export function writeGallery(directory, changes) {
  const rows = changes.map(([name, reason]) => ({
    name,
    reason,
    files: ['expected', 'current', 'diff'].map((folder) =>
      existsSync(join(directory, folder, name)) ? './' + folder + '/' + name : null,
    ),
  }))
  const data = JSON.stringify(rows).replaceAll('<', '\\u003c')
  writeFileSync(
    join(directory, 'index.html'),
    `<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>밍글 · 화면 변경 검토</title>
<style>
*{box-sizing:border-box}body{background:#f8f9fc;font:15px/1.55 "Apple SD Gothic Neo","Malgun Gothic",sans-serif;color:#232537;margin:0 auto;max-width:1488px;padding:24px}
header,nav,section{display:flex;gap:12px;align-items:center;flex-wrap:wrap}header{justify-content:space-between}h1{font-size:24px;margin:0}
b{color:#5841bb}button,select{font:inherit;color:inherit;min-height:40px;border:1px solid #dedee6;border-radius:9px;padding:6px 12px;background:white;max-width:100%}
button{cursor:pointer;font-weight:600}button:disabled{opacity:.6;cursor:default}button[aria-pressed=true]{background:#5841bb;color:white;border-color:#5841bb}
nav{margin:16px 0;gap:6px}section{margin:12px 0}output{color:#585e77}figure{margin:0;overflow:auto;background:white;border:1px solid #dedee6;border-radius:14px}
img{display:block;max-width:100%;height:auto;margin:auto}img.zoom{max-width:none}#zoom{margin-left:auto}
</style>
<header><h1>밍글 · 화면 변경 검토</h1><b id="count"></b></header>
<section><label for="screen">화면</label><select id="screen"></select><output id="reason" aria-live="polite"></output></section>
<nav aria-label="비교 방식"><button>기준</button><button>변경 후</button><button>차이</button><button id="zoom">원본 크기</button></nav>
<figure tabindex="0"><img id="shot" alt=""></figure>
<script>
const rows=${data}, byId=id=>document.getElementById(id), menu=byId('screen'), picture=byId('shot');
const buttons=Array.from(document.querySelectorAll('button:not(#zoom)'));
rows.forEach(({name},i)=>menu.add(new Option(name,String(i))));
let mode=2;
function display(){
const row=rows[menu.selectedIndex];
if (!row) return;
if(!row.files[mode])mode=row.files[1]?1:0;
byId('count').textContent=(menu.selectedIndex+1)+' / '+rows.length;
byId('reason').textContent=row.reason;
buttons.forEach((button,i)=>{button.disabled=!row.files[i];button.setAttribute('aria-pressed',String(i===mode))});
picture.alt=row.name+' · '+buttons[mode].textContent;
picture.src=row.files[mode];
}
buttons.forEach((button,i)=>button.onclick=()=>{mode=i;display()});
menu.onchange=display;
byId('zoom').onclick=()=>{byId('zoom').textContent=picture.classList.toggle('zoom')?'화면에 맞춤':'원본 크기'};
display();
</script></html>`,
  )
}

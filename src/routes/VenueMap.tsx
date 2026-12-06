import { useRef, useState, type PointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { supabase } from '../lib/supabase'
import { clamp, dragRect, goalPoint, locateVenue, pixelToMetres, rectCorners, snapGoal, type Geo, type Point, type Rect } from '../lib/venueMap'

type Pitch = { name:string; rect:Rect; goals:Point[] }
type Spot = { name:string; point:Point; height:number }
type Mode = 'terrain'|'poste'|'ligne'
type Drag = { start:Point; initial:Rect; pitch:number; action:'move'|'resize'|'goal'; goal:number }
const firstPitch = ():Pitch => ({name:'Terrain 1',rect:{x:0,y:0,w:1,h:1},goals:[[0.5,0],[0.5,1]]})
const initialId = () => crypto.randomUUID()

export default function VenueMap() {
  const nav = useNavigate()
  const [id] = useState(initialId)
  const [name,setName] = useState('')
  const [width,setWidth] = useState(68), [length,setLength] = useState(105)
  const [estimated,setEstimated] = useState(true), [template,setTemplate] = useState('full_11')
  const [gps,setGps] = useState<Geo|null>(null), [gpsMsg,setGpsMsg] = useState('')
  const [pitches,setPitches] = useState<Pitch[]>([firstPitch()])
  const [spots,setSpots] = useState<Spot[]>([])
  const [index,select] = useState(0), [mode,setMode] = useState<Mode>('terrain')
  const [lines,setLines] = useState<Point[][]>([]), [lineStart,setLineStart] = useState<Point|null>(null)
  const [busy,setBusy] = useState(false), [error,setError] = useState('')
  const svg = useRef<SVGSVGElement>(null), drag = useRef<Drag|null>(null)
  const w = clamp(width||5,5,100), h = clamp(length||10,10,130)
  const pad = Math.max(w,h)*0.07
  const metres = ([x,y]:Point):Point => [x*w,y*h]
  function pointer(e:PointerEvent):Point {
    const [x,y] = pixelToMetres([e.clientX,e.clientY],svg.current!.getBoundingClientRect(),[w+2*pad,h+2*pad])
    return [x-pad,y-pad]
  }
  function edit(i:number, change:Partial<Pitch>) {
    setPitches(prev=>prev.map((p,j)=>j===i?{...p,...change}:p))
  }
  function begin(e:PointerEvent,i:number, action:Drag['action'], goal=0) {
    if (mode!=='terrain') return
    e.stopPropagation()
    select(i)
    drag.current={start:pointer(e),initial:pitches[i].rect,pitch:i,action,goal}
    svg.current!.setPointerCapture(e.pointerId)
  }
  function move(e:PointerEvent) {
    const d=drag.current
    if(!d) return
    const [x,y]=pointer(e)
    if(d.action==='goal'){
      const r=d.initial
      const snapped=snapGoal({x:r.x*w,y:r.y*h,w:r.w*w,h:r.h*h},[x,y])
      edit(d.pitch,{goals:pitches[d.pitch].goals.map((g,j)=>j===d.goal?snapped:g)})
    } else {
      const r=d.initial
      const moved=dragRect({x:r.x*w,y:r.y*h,w:r.w*w,h:r.h*h},x-d.start[0],y-d.start[1],[w,h],d.action==='resize')
      edit(d.pitch,{rect:{x:moved.x/w,y:moved.y/h,w:moved.w/w,h:moved.h/h}})
    }
  }
  function place(e:PointerEvent) {
    const [x,y]=pointer(e)
    if(mode==='poste'){
      setSpots(prev=>[...prev,{name:'Poste '+(prev.length+1),point:[x/w,y/h],height:1.6}])
      setMode('terrain')
    }
    if(mode==='ligne'){
      const p:Point=[clamp(x/w,0,1),clamp(y/h,0,1)]
      if(lineStart){setLines(prev=>[...prev,[lineStart,p]]);setLineStart(null)}
      else setLineStart(p)
    }
  }
  async function save() {
    setBusy(true); setError('')
    try {
      const field = {length_m:length,width_m:width,is_estimated:estimated,marking_template:template,
        ...(template==='custom'?{custom_lines:lines.map(([a,b])=>({type:'segment',start:metres(a),end:metres(b)}))}:{})}
      const {error:err}=await supabase.rpc('save_venue_map',{v_id:id,v_name:name,v_lat:gps?.lat??null,v_lon:gps?.lon??null,field,
        pitches:pitches.map(p=>({name:p.name,polygon_m:rectCorners(p.rect).map(metres),goals:p.goals.map(g=>metres(goalPoint(p.rect,g)))})),
        spots:spots.map(s=>({name:s.name,x_m:s.point[0]*w,y_m:s.point[1]*h,height_m:s.height}))})
      if(err) throw err
      nav('/match/nouveau?complexe='+id)
    } catch(e){setError((e as Error).message)} finally{setBusy(false)}
  }
  const selected=pitches[index]
  return <form className="space-y-4" onSubmit={e=>{e.preventDefault();void save()}}>
    <PageHeader
      backTo="/match/nouveau"
      backLabel="Nouveau match"
      title="Cartographier un complexe"
      crumbs={[{ label: 'Matchs', to: '/' }, { label: 'Nouveau match', to: '/match/nouveau' }, { label: 'Complexe' }]}
    />
    <label className="label">Nom du complexe<input required className="input" value={name} onChange={e=>setName(e.target.value)}/></label>
    <button type="button" className="btn-ghost" onClick={()=>void locateVenue().then(p=>{
      setGps({lat:Math.round(p.lat*1000)/1000,lon:Math.round(p.lon*1000)/1000})
      setGpsMsg('Position approximative du complexe ajoutée.')
    }).catch(()=>setGpsMsg('GPS indisponible. Tu peux continuer.'))}>Situer le complexe avec mon GPS</button>
    {gpsMsg&&<p role="status">{gpsMsg}</p>}
    <div className="grid grid-cols-2 gap-3">{([['Longueur (m)',length,setLength,10,130],['Largeur (m)',width,setWidth,5,100]] as const).map(([label,v,set,min,max])=>
      <label key={label} className="label">{label}<input required type="number" step="0.01" min={min} max={max} className="input" value={v||''} onChange={e=>set(Number(e.target.value))}/></label>)}</div>
    <label className="block"><input type="checkbox" checked={estimated} onChange={e=>setEstimated(e.target.checked)}/> Dimensions estimées</label>
    <label className="label">Lignes peintes<select className="input" value={template} onChange={e=>{setTemplate(e.target.value);setMode('terrain');setLineStart(null)}}>
      <option value="full_11">11 contre 11</option><option value="full_7">7 contre 7</option><option value="none">Sans lignes</option><option value="custom">Personnalisées</option></select></label>
    <p className="text-sm text-white/70">{mode==='poste'?'Touche la position de la caméra, même juste hors du terrain.':mode==='ligne'?'Touche les deux extrémités de chaque ligne peinte.':'Déplace le terrain loué. Le carré change sa taille. Les deux ronds placent les buts.'}</p>
    <svg ref={svg} viewBox={[-pad,-pad,w+2*pad,h+2*pad].join(' ')} aria-label="Schéma du complexe en mètres"
      style={{aspectRatio:(w+2*pad)/(h+2*pad),maxHeight:'60vh',width:'auto',maxWidth:'100%',touchAction:'none'}} className="mx-auto block rounded-xl bg-card"
      onPointerDown={place} onPointerMove={move} onPointerUp={()=>{drag.current=null}} onPointerCancel={()=>{drag.current=null}}>
      <rect width={w} height={h} fill="#133f34"/>
      {template.startsWith('full')&&<g fill="none" stroke="#c4d7c9" strokeWidth=".45"><rect width={w} height={h}/><path d={'M0 '+h/2+'h'+w}/>
        <circle cx={w/2} cy={h/2} r={Math.min(template==='full_11'?9.15:6,w*.18)}/>
        {[0,1].map(end=><rect key={end} x={w*.2} y={end?h-h*.157:0} width={w*.6} height={h*.157}/>)}</g>}
      {template==='custom'&&lines.map(([a,b],i)=><line key={i} x1={a[0]*w} y1={a[1]*h} x2={b[0]*w} y2={b[1]*h} stroke="white" strokeWidth=".55"/>)}
      {lineStart&&<circle cx={lineStart[0]*w} cy={lineStart[1]*h} r="1" fill="white"/>}
      {pitches.map((p,i)=>{const r=p.rect;return <g key={i} opacity={i===index?1:0.7}>
        <rect x={r.x*w} y={r.y*h} width={r.w*w} height={r.h*h} fill={i===index?'#2ce59344':'#82cfff22'} stroke={i===index?'#7af6b0':'#89caff'} strokeWidth=".65" onPointerDown={e=>begin(e,i,'move')}/>
        <text x={(r.x+r.w/2)*w} y={(r.y+r.h/2)*h} fontSize={w*.043} textAnchor="middle" fill="white" pointerEvents="none">{p.name}</text>
        {i===index&&<><rect x={(r.x+r.w)*w-pad*.48} y={(r.y+r.h)*h-pad*.48} width={pad*.96} height={pad*.96} fill="white" onPointerDown={e=>begin(e,i,'resize')}/>
          {p.goals.map((g,j)=>{const [x,y]=metres(goalPoint(r,g));return <circle key={j} cx={x} cy={y} r={pad*.43} fill="#ffc657" onPointerDown={e=>begin(e,i,'goal',j)}/>})}</>}
      </g>})}
      {spots.map((s,i)=><circle key={i} cx={s.point[0]*w} cy={s.point[1]*h} r={pad*.42} fill="#ff8397" stroke="white" strokeWidth=".5"/>)}
    </svg>
    <div className="flex flex-wrap gap-2">{pitches.map((p,i)=><button type="button" key={i} className="btn-ghost" aria-pressed={i===index} onClick={()=>{select(i);setMode('terrain')}}>{p.name||'Terrain'}</button>)}</div>
    <label className="label">Nom du terrain sélectionné<input required className="input" value={selected.name} onChange={e=>edit(index,{name:e.target.value})}/></label>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-ghost" disabled={pitches.length>=6} onClick={()=>{const i=pitches.length;setPitches([...pitches,{...firstPitch(),name:'Terrain '+(i+1),rect:{x:.5,y:0,w:.5,h:.5}}]);select(i);setMode('terrain')}}>Ajouter un terrain</button>
      {pitches.length>1&&<button type="button" className="btn-ghost" onClick={()=>{setPitches(pitches.filter((_,i)=>i!==index));select(0)}}>Retirer ce terrain</button>}
      <button type="button" className="btn-ghost" onClick={()=>setMode('poste')}>Placer une caméra</button>
      {template==='custom'&&<button type="button" className="btn-ghost" onClick={()=>setMode('ligne')}>Tracer une ligne</button>}
    </div>
    {spots.map((s,i)=><div className="grid grid-cols-2 gap-2" key={i}>
      <label className="label">Poste de caméra<input required className="input" value={s.name} onChange={e=>setSpots(spots.map((v,j)=>i===j?{...v,name:e.target.value}:v))}/></label>
      <label className="label">Hauteur (m)<input required className="input" type="number" step=".1" min=".1" max="80" value={s.height||''} onChange={e=>setSpots(spots.map((v,j)=>i===j?{...v,height:Number(e.target.value)}:v))}/></label>
      <button type="button" className="btn-ghost" onClick={()=>setSpots(spots.filter((_,j)=>j!==i))}>Retirer ce poste</button></div>)}
    {error&&<p role="alert" className="text-alert">{error}</p>}
    <button className="btn-primary w-full" disabled={busy}>Enregistrer le complexe</button>
  </form>
}


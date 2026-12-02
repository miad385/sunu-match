import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { locateVenue, nearestVenue } from '../lib/venueMap'

type Choice = { id:string; name:string }
type Field = { id:string; venue_pitches:Choice[]; venue_camera_spots:Choice[] }
type Venue = Choice & { lat:number|null; lon:number|null; venue_fields:Field[] }
export type MatchMap = { venue_id:string|null; venue_pitch_id:string|null; camera_spot_id:string|null }
export const emptyMap:MatchMap = {venue_id:null,venue_pitch_id:null,camera_spot_id:null}

export function VenueSelect({ value, change, userId, initialVenue }: {
  value:MatchMap; change:(v:MatchMap)=>void; userId?:string; initialVenue:string|null
}) {
  const [venues,setVenues]=useState<Venue[]>([]), [notice,setNotice]=useState('')
  const [last,setLast]=useState<Record<string,string>>({})
  useEffect(()=>{
    let current=true
    async function load(){
      const {data,error}=await supabase.from('venues').select('id,name,lat,lon,venue_fields(id,venue_pitches(id,name),venue_camera_spots(id,name))').order('name')
      if(!current) return
      if(error){setNotice(error.message);return}
      const all=(data as Venue[]).filter(v=>v.venue_fields.some(f=>f.venue_pitches.length))
      setVenues(all)
      const previous:Record<string,string>={}
      if(userId){
        const history=await supabase.from('matches').select('venue_id,camera_spot_id').eq('owner_id',userId)
          .not('camera_spot_id','is',null).order('created_at',{ascending:false})
        for(const row of history.data??[]) previous[row.venue_id]??=row.camera_spot_id
      }
      if(!current)return
      setLast(previous)
      const chosen=all.find(v=>v.id===initialVenue)
      if(chosen) change(selectVenue(chosen,previous))
    }
    void load()
    return ()=>{current=false}
  },[userId,initialVenue,change])
  const venue=venues.find(v=>v.id===value.venue_id)
  const field=venue?.venue_fields.find(f=>f.venue_pitches.some(p=>p.id===value.venue_pitch_id))
  async function nearby(){
    try{
      const nearest=nearestVenue(await locateVenue(),venues)
      if(nearest){change(selectVenue(nearest,last));setNotice('Complexe proposé à moins de 300 m.')}
      else setNotice('Aucun complexe cartographié à moins de 300 m.')
    }catch{setNotice('GPS indisponible. Choisis le complexe dans la liste.')}
  }
  return <section className="card space-y-3"><label className="label">Complexe<select className="input" value={value.venue_id??''} onChange={e=>change(selectVenue(venues.find(v=>v.id===e.target.value),last))}>
    <option value="">Sans complexe cartographié</option>{venues.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
    <div className="flex flex-wrap gap-2"><button type="button" className="btn-ghost" onClick={()=>void nearby()}>Proposer le complexe près de moi</button>
    <Link className="btn-ghost" to="/complexes/nouveau">Cartographier un complexe</Link></div>
    {notice&&<p role="status" className="text-sm">{notice}</p>}
    {venue&&<><label className="label">Terrain loué<select className="input" value={value.venue_pitch_id??''} onChange={e=>change(selectVenue(venue,last,e.target.value))}>
    {venue.venue_fields.flatMap(f=>f.venue_pitches.map(p=><option value={p.id} key={p.id}>{p.name}</option>))}</select></label>
    <label className="label">Poste de caméra<select className="input" value={value.camera_spot_id??''} onChange={e=>change({...value,camera_spot_id:e.target.value||null})}>
    <option value="">Poste inconnu</option>{field?.venue_camera_spots.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select></label></>}
  </section>
}

function selectVenue(venue:Venue|undefined,last:Record<string,string>,pitch?:string):MatchMap{
  if(!venue)return emptyMap
  const fields=venue.venue_fields.filter(f=>f.venue_pitches.length)
  const field=(pitch?fields.find(f=>f.venue_pitches.some(p=>p.id===pitch)):fields.find(f=>f.venue_camera_spots.some(s=>s.id===last[venue.id])))??fields[0]
  return {venue_id:venue.id,venue_pitch_id:pitch??field.venue_pitches[0].id,
    camera_spot_id:field.venue_camera_spots.find(s=>s.id===last[venue.id])?.id??null}
}


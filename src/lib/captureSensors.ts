import { locateVenue, type Geo } from './venueMap'

type OrientationAPI = { requestPermission?:()=>Promise<string> }
export type SensorSample = { t_ms:number; alpha:number|null; beta:number|null; gamma:number|null; absolute:boolean }
type Document = { orientation:SensorSample[]; gps:Geo|null }

export function captureSensors(target:Window, orientation:OrientationAPI|undefined,
  locate:()=>Promise<Geo> = locateVenue, clock=()=>performance.now()) {
  const document:Document={orientation:[],gps:null}
  let start:number|null=null, stopped=false, last=-Infinity
  const listen=(e:DeviceOrientationEvent)=>{
    if(start===null || stopped || (e.alpha===null&&e.beta===null&&e.gamma===null))return
    const t=clock()-start
    if(t-last<1000/30-1)return
    last=t
    document.orientation.push({t_ms:Math.round(t),alpha:e.alpha,beta:e.beta,gamma:e.gamma,absolute:e.absolute})
  }
  // Les demandes démarrent dans le gestionnaire du geste avant tout aller-retour réseau.
  if(orientation){
    try {
      const granted=orientation.requestPermission?orientation.requestPermission():Promise.resolve('granted')
      void granted.then(p=>{if(p==='granted'&&!stopped)target.addEventListener('deviceorientation',listen)}).catch(()=>{})
    }catch{ /* Capteur facultatif. */ }
  }
  void locate().then(p=>{
    // Même précision que la carte publique du complexe, aucun trajet ni point GPS brut conservé.
    if(!stopped)document.gps={lat:Math.round(p.lat*1000)/1000,lon:Math.round(p.lon*1000)/1000}
  }).catch(()=>{})
  return {
    start(){start??=clock()},
    stop(){
      stopped=true
      target.removeEventListener('deviceorientation',listen)
      return document.orientation.length||document.gps ? document : null
    },
  }
}


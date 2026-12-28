import {
  ArrowLeft, ArrowRight, Bot, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsRight, CircleHelp,
  Copy, Expand, Eye, Fingerprint, Focus, Gamepad2, Gauge, ImagePlus, Keyboard, Landmark, LocateFixed, MapPin, Maximize,
  Minimize, Monitor, Move, Pause, PersonStanding, Play, RefreshCw, RotateCcw, Router, ScanFace, ScanLine, Settings,
  ShieldCheck, Swords, Trash2, Trophy, Unplug, UserRound, UsersRound, Video, VideoOff, Volume2, VolumeX, Wifi, X, Zap, ZoomIn,
} from 'lucide'

const icons = {
  ArrowLeft, ArrowRight, Bot, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsRight, CircleHelp,
  Copy, Expand, Eye, Fingerprint, Focus, Gamepad2, Gauge, ImagePlus, Keyboard, Landmark, LocateFixed, MapPin, Maximize,
  Minimize, Monitor, Move, Pause, PersonStanding, Play, RefreshCw, RotateCcw, Router, ScanFace, ScanLine, Settings,
  ShieldCheck, Swords, Trash2, Trophy, Unplug, UserRound, UsersRound, Video, VideoOff, Volume2, VolumeX, Wifi, X, Zap, ZoomIn,
}
export function icon(name: keyof typeof icons, cls='') {
  const items=icons[name][2]!
  return `<svg viewBox="0 0 24 24" class="icon ${cls}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${items.map(([tag,attrs])=>`<${tag} ${Object.entries(attrs).map(([k,v])=>`${k}="${v}"`).join(' ')} />`).join('')}</svg>`
}
export const $ = <T extends HTMLElement=HTMLElement>(css:string,root:ParentNode=document) => root.querySelector<T>(css)!
export const $$ = <T extends HTMLElement=HTMLElement>(css:string,root:ParentNode=document) => Array.from(root.querySelectorAll<T>(css))
export const panel = $<HTMLDialogElement>('#panel')
export const attrs=(s:string)=>`title="${s}" aria-label="${s}"`
export const closeButton = `<button class="icon-btn close-btn" data-command="close" ${attrs('Close')}>${icon('X')}</button>`
export const heading=(caption:string,title:string)=>`<header class="panel-head"><div><p class="eyebrow">${caption}</p><h2>${title}</h2></div>${closeButton}</header>`
let noticeHandle:number
export function notice(msg:string) {
  const el=$('#notice')
  el.textContent=msg
  el.classList.add('shown')
  clearTimeout(noticeHandle)
  noticeHandle=window.setTimeout(()=>el.classList.remove('shown'),3100)
}

export function storageGet<T>(key:string, fallback:T):T {
  try {
    const saved=localStorage.getItem('kinetik-'+key)
    return saved ? JSON.parse(saved) : fallback
  } catch {return fallback}
}
export function storageSet(key:string,value:unknown) {
  try { localStorage.setItem('kinetik-'+key, JSON.stringify(value));return true } catch { return false }
}

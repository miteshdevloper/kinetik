export const paint = {
  fabric: '#262731',
  rubber: '#242733',
  ink: '#11131a',
  iron: '#4e5360',
  steel: '#8e95a2',
  bolt: '#bdc0ca',
  glass: '#121724',
  white: '#ecede9',
}

export const looks = [
  { name: 'Raze', accent: '#ff5527', light: '#ff4114', shell: '#db3419', trim: '#ff5423', dark: '#671511', cloth: '#bc2416', band: '#ff5922', number: '01' },
  { name: 'Echo', accent: '#40ccff', light: '#08d7ff', shell: '#d7e3ee', trim: '#eff8fb', dark: '#21416c', cloth: '#196798', band: '#00aefa', number: '02' },
  { name: 'Onyx', accent: '#ffd04d', light: '#ffc626', shell: '#343339', trim: '#ecae40', dark: '#74501f', cloth: '#b4741d', band: '#ffbe25', number: '03' },
  { name: 'Volt', accent: '#e997ff', light: '#d454ff', shell: '#8344ba', trim: '#d294fe', dark: '#341650', cloth: '#621c82', band: '#cc50ff', number: '04' },
]
export type Look = (typeof looks)[number]
export const stages = ['Neon District', 'Frost Shrine', 'Iron Foundry']

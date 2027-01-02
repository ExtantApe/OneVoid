// OneVoid acceptance suite. Usage: node suite.mjs <26.2|26.3> [test names...]
// Runs on a fresh throwaway server on 127.0.0.1:25621, which is deleted afterwards.
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { Server, bot, bots, heard, count, summary, sleep, REAL_WAYCAVE, LANTERNGRAVES } from './lib.mjs'

const version = process.argv[2] ?? '26.2'
const only = process.argv.slice(3)
const results = []
let s
// Where the Waycave puts players: the stand-in's pad, or two blocks in front of the real station gate (set in setup).
let LANDING = { dim: 'minecraft:overworld', x: 0.5, z: 3.5 }
let GATE = null
const atLanding = w => w.dim === LANDING.dim && Math.abs(w.x - LANDING.x) < 1 && Math.abs(w.z - LANDING.z) < 1
// D431: every OneBlock death respawns on the player's own island, on top of the one block. Ash's island is the first, at 0 100 0.
const onIsland = w => w.dim === 'minecraft:oneblock' && Math.abs(w.x - 0.5) < 1.5 && Math.abs(w.z - 0.5) < 1.5 && w.y > 100.5 && w.y < 102.5
// A player's death in the console, whichever way vanilla words it.
const diedLine = name => new RegExp(`${name} (fell out of the world|left the confines of this world|didn't want to live|was killed|died)`)

const TEST_CONFIG = {
  '    one-in: 3': '    one-in: 1',
  'within-seconds: 6': 'within-seconds: 6',
  "  featherfall:\n    enabled: true\n    minutes: 5": "  featherfall:\n    enabled: true\n    minutes: 1",
  "  void-safe:\n    enabled: true\n    # While it lasts, falling into the void lifts the player back to their bell instead.\n    minutes: 2":
    "  void-safe:\n    enabled: true\n    # While it lasts, falling into the void lifts the player back to their bell instead.\n    minutes: 1",
  "  bountiful-block:\n    enabled: true\n    # Double drops from the player's own one block.\n    minutes: 5":
    "  bountiful-block:\n    enabled: true\n    # Double drops from the player's own one block.\n    minutes: 1",
  "  island-travel:\n    enabled: true\n    minutes: 5": "  island-travel:\n    enabled: true\n    minutes: 1",
}

function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

async function where(name) {
  const dim = (await s.run(`data get entity ${name} Dimension`, /entity data: "([^"]+)"/))[1]
  const pos = (await s.run(`data get entity ${name} Pos`, /entity data: \[(-?[\d.]+)d, (-?[\d.]+)d, (-?[\d.]+)d\]/)).slice(1, 4).map(Number)
  return { dim, x: pos[0], y: pos[1], z: pos[2] }
}

async function bellOf(name) {
  const m = await s.run(`onevoid bell ${name}`, /way bell is at (-?\d+) (-?\d+) (-?\d+)|has no island/)
  return m[1] === undefined ? null : { x: +m[1], y: +m[2], z: +m[3] }
}

async function isBlock(x, y, z, block, world = 'oneblock') {
  const m = await s.run(`execute in minecraft:${world} if block ${x} ${y} ${z} ${block}`, /Test (passed|failed)/)
  return m[1] === 'passed'
}

function meterOf(b) {
  const f = s.path(`plugins/OneVoid/players/${b.player.uuid}.yml`)
  if (!existsSync(f)) return 0
  const m = readFileSync(f, 'utf8').match(/points: ([\d.]+)/)
  return m ? +m[1] : 0
}

const FACING = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }

async function gate(name) {
  if (!REAL_WAYCAVE) {
    await s.run(`standin gate ${name} oneblock`, /standin gate \S+ handled=(true|false)/)
    await sleep(2500)
    return
  }
  // The real thing: stand three blocks out from the station's OneBlock gate and walk in. A try that lands in the
  // gate's cooldown is tried again.
  const b = bots.get(name)
  const [dx, dz] = FACING[GATE.facing]
  for (let i = 0; i < 4; i++) {
    await s.run(`execute in minecraft:waycave run tp ${name} ${GATE.x + 0.5 + dx * 3} ${GATE.y} ${GATE.z + 0.5 + dz * 3}`, /Teleported/)
    await sleep(1500)
    const end = Date.now() + 5000
    b.setControlState('forward', true)
    let last = b.entity.position.clone()
    try {
      while (Date.now() < end) {
        const p = b.entity.position
        // Stop at the gate, or the moment the bot is moved somewhere else (handed over), so it doesn't walk on.
        if (Math.hypot(p.x - (GATE.x + 0.5), p.z - (GATE.z + 0.5)) < 0.4 || p.distanceTo(last) > 4) break
        last = p.clone()
        await b.lookAt(p.offset(GATE.x + 0.5 - p.x, 1.6, GATE.z + 0.5 - p.z), true)
        await sleep(50)
      }
    } finally { b.setControlState('forward', false) }
    await sleep(2500)
    if ((await where(name)).dim === 'minecraft:oneblock') return
    await sleep(3000)
  }
}

/** Ring the bell: right-click it as the bot, n times, gap ms apart. */
async function ring(b, bell, n, gap = 700) {
  const block = b.blockAt(new (await import('vec3')).Vec3(bell.x, bell.y, bell.z))
  for (let i = 0; i < n; i++) {
    await b.activateBlock(block)
    await sleep(gap)
  }
}

async function setup() {
  s = new Server(version)
  s.prepare({ config: TEST_CONFIG })
  await s.start()
  await s.run('mv create oneblock normal -g Oneblock', /World 'oneblock' created/, 60000)
  await s.run('ob set 500 0 100 0 oneblock', /island diameter/)
  await s.run('ob autojoin false', /autojoin is now disabled/)
  await s.run('ob rebirth_on_the_island false', /rebirth_on_the_island is now disabled/)
  await sleep(3000) // let OneBlock write its config before the stop, or the setting can be lost
  await s.stop()
  // Multiverse-Inventories groups, written while the server is down so it can't save over them.
  writeFileSync(s.path('plugins/Multiverse-Inventories/groups.yml'),
    'groups:\n  Lobby:\n    worlds:\n    - world\n' + (REAL_WAYCAVE ? '    - waycave\n' : '') + '    shares:\n    - all\n  OneBlock:\n    worlds:\n    - oneblock\n    shares:\n    - all\n')
  await s.start()
  await s.run('gamerule minecraft:immediate_respawn true', /./)
  // Superflat lobbies spawn slimes even with monsters off, and a slime killing an idle bot spoils the inventory counts.
  for (const w of ['overworld', ...(REAL_WAYCAVE ? ['waycave'] : [])]) {
    await s.run(`execute in minecraft:${w} run gamerule minecraft:spawn_mobs false`, /./)
    await s.run(`execute in minecraft:${w} run kill @e[type=slime]`, /./)
  }
  await s.run('execute in minecraft:oneblock run gamerule minecraft:immediate_respawn true', /./)
  if (REAL_WAYCAVE) {
    for (const w of ['world', 'waycave', 'oneblock']) await s.run(`lp group default permission set multiverse.access.${w} true`, /Set|already/)
    // Waycave lays the cave out again when a world comes up and says so when every gate can be walked to. The
    // gates are read only after that, because the first answer from `gate list` can still be the old layout.
    for (let i = 0; i < 60 && !/The cave is built and every chamber and gate can be walked to/.test(s.log); i++) await sleep(1000)
    if (!/The cave is built and every chamber and gate can be walked to/.test(s.log)) throw new Error('Waycave never finished building the cave')
    await sleep(2000)
    // New worlds get their gates within about 30 seconds.
    for (let i = 0; i < 20 && !GATE; i++) {
      const m = s.mark(); s.cmd('gate list'); await sleep(1500)
      const g = s.since(m).match(/station-oneblock: (\S+) (-?\d+) (-?\d+) (-?\d+) (\w+) -> (\S+)/)
      if (g) GATE = { world: g[1], x: +g[2], y: +g[3], z: +g[4], facing: g[5], dest: g[6] }
      else await sleep(3000)
    }
    if (!GATE) throw new Error('The real Waycave made no station-oneblock gate')
    const [dx, dz] = FACING[GATE.facing]
    LANDING = { dim: `minecraft:${GATE.world}`, x: GATE.x + 0.5 + dx * 2, z: GATE.z + 0.5 + dz * 2 }
    console.log('real Waycave: gate', JSON.stringify(GATE), 'landing', JSON.stringify(LANDING))
  }
  const status = await s.run('onevoid status', /No problems found|Waycave|OneBlock|Lantern|circles/)
  console.log('status:', s.log.slice(-800).split('\n').filter(l => /OneVoid|- /.test(l)).slice(-5).join(' / '))
}

function uuidInts(u) {
  const h = u.replace(/-/g, '')
  return [0, 8, 16, 24].map(i => { const v = parseInt(h.slice(i, i + 8), 16); return v > 0x7fffffff ? v - 0x100000000 : v })
}

/** How many item entities are within r of a spot in the OneBlock world, and how many items they hold. */
/** Waits until the bot's own inventory shows the item: a toss straight after a /give can find the hand still empty. */
async function holds(b, name, timeout = 5000) {
  const end = Date.now() + timeout
  while (count(b, name) === 0) {
    if (Date.now() > end) throw new Error(`${b.username} never received ${name}`)
    await sleep(100)
  }
}

async function itemsNear(x, y, z, r) {
  const m = await s.run(`execute in minecraft:oneblock if entity @e[type=item,x=${x},y=${y},z=${z},distance=..${r}]`, /Test (passed|failed).*/)
  console.log('   itemsNear:', m[0])
  const c = m[0].match(/count:? (\d+)/i)
  return m[1] === 'passed' ? +(c?.[1] ?? 1) : 0
}

/** Gold ingots lying near a spot in OneBlock, summed over every stack. Other items there don't count. */
async function goldNear(x, y, z, r) {
  const m = s.mark()
  s.cmd(`execute in minecraft:oneblock as @e[type=item,x=${x},y=${y},z=${z},distance=..${r},nbt={Item:{id:"minecraft:gold_ingot"}}] run data get entity @s Item.count`)
  s.cmd('say gold-count-done')
  await s.waitFor(/gold-count-done/, 20000, m)
  return [...s.since(m).matchAll(/has the following entity data: (\d+)/g)].reduce((n, g) => n + +g[1], 0)
}

async function platform(on = true) {
  await s.run(`execute in minecraft:oneblock run fill -6 100 -6 6 100 6 ${on ? 'minecraft:stone replace minecraft:air' : 'minecraft:air replace minecraft:stone'}`, /Successfully|No blocks|filled|Changed/)
}

async function home(b) {
  let w = await where(b.username)
  if (w.dim !== 'minecraft:oneblock') { await gate(b.username); await sleep(1000) }
}

async function window(b, timeout = 8000) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(b.username + ': no menu opened')), timeout)
    b.once('windowOpen', w => { clearTimeout(t); setTimeout(() => res(w), 400) })
  })
}

function titleOf(w) {
  const t = w.title
  return typeof t === 'string' ? t : JSON.stringify(t)
}

async function click(b, slot) {
  await b.clickWindow(slot, 0, 0)
  await sleep(600)
}

async function sneakRing(b, bell) {
  const opened = window(b)
  b.setControlState('sneak', true)
  await sleep(300)
  await ring(b, bell, 1, 200)
  b.setControlState('sneak', false)
  return opened
}

async function takeReward(b, id) {
  await s.run(`onevoid offer ${b.username} ${id}`, /offered/)
  const w = window(b)
  b.chat('/onevoid reward')
  await w
  await click(b, 11)
  const again = window(b).catch(() => null)
  await sleep(300)
  await again
  await click(b, 11)
  await sleep(1000)
}

async function effects(name) {
  const m = await s.run(`data get entity ${name} active_effects`, /entity data: (.*)|no entity data|Found no elements/)
  return m[1] ?? ''
}

async function invData(name) {
  return (await s.run(`data get entity ${name} Inventory`, /entity data: (.*)|Found no elements/))[1] ?? ''
}

const tests = {
  /** Server-only checks, for versions bots can't stay connected to (26.3 through ViaVersion). */
  async serverOnly() {
    check('server: OneVoid enabled', /Enabling OneVoid v/.test(s.log) && !/Error occurred while enabling OneVoid/.test(s.log))
    // K1071: LanternGraves is optional and declared load BEFORE, so with it installed it starts first.
    const lines = s.log.split('\n'), at = re => lines.findIndex(l => re.test(l))
    if (LANTERNGRAVES) check('server: LanternGraves is enabled before OneVoid', at(/Enabling LanternGraves v/) >= 0 && at(/Enabling LanternGraves v/) < at(/Enabling OneVoid v/))
    else check('server: OneVoid starts without LanternGraves', at(/Enabling LanternGraves/) < 0 && at(/Enabling OneVoid v/) >= 0)
    await sleep(12000) // OneBlock loads its world a few seconds after startup
    const m = s.mark(); s.cmd('onevoid status'); await sleep(2000)
    const out = s.since(m)
    check('server: OneBlock world found and Waycave landing ready', /OneBlock world: oneblock/.test(out) && /Waycave landing: ready/.test(out), out.split('\n').filter(l => / - /.test(l)).join(' / '))
    // With LanternGraves making graves in the OneBlock world, that's the one problem; without it, there are none.
    if (LANTERNGRAVES) check('server: warns that LanternGraves makes graves in the OneBlock world', /LanternGraves is making graves in the OneBlock world/.test(out), out.split('\n').filter(l => / - /.test(l)).join(' / '))
    else check('server: no problems reported', /No problems found/.test(out))
    if (!REAL_WAYCAVE) {
      const r = await s.run('standin gate Nobody oneblock', /no such player|handled=/)
      check('server: hand-over command path loads', !!r)
    } else check('server: the real Waycave made the OneBlock gate', !!GATE, JSON.stringify(GATE))
    const startup = s.log.split('\n').filter(l => /\[OneVoid\]/.test(l) && /WARN/.test(l) && !(LANTERNGRAVES && /LanternGraves is making graves/.test(l)))
    check('server: no startup warnings once set up', startup.length === 0, startup.join(' / '))
  },

  async firstVisit() {
    const a = await bot('Ash')
    await s.run('give Ash diamond 5', /Gave/)
    await sleep(500)
    const lobbyBefore = summary(a)
    await gate('Ash')
    const w = await where('Ash')
    check('first visit: in the OneBlock world', w.dim === 'minecraft:oneblock', JSON.stringify(w))
    check('first visit: standing on the island', Math.abs(w.x - 0.5) < 2 && Math.abs(w.z - 0.5) < 2 && w.y > 100 && w.y < 103, `${w.x},${w.y},${w.z}`)
    check('first visit: empty OneBlock inventory', count(a) === 0, JSON.stringify(summary(a)))
    const bell = await bellOf('Ash')
    check('first visit: way bell placed', bell && await isBlock(bell.x, bell.y, bell.z, 'minecraft:bell'), JSON.stringify(bell))
    check('first visit: lobby items stayed behind', lobbyBefore.diamond === 5)
    await heard(a, /Your island!/, 5000).then(() => check('first visit: welcome message', true)).catch(e => check('first visit: welcome message', false, e.message))
    a.quit(); await sleep(1000)
  },

  async islandDeath() {
    const a = await bot('Ash')
    await home(a)
    await platform(true)
    await s.run('execute in minecraft:oneblock run forceload add -16 -16 15 15', /./)
    // Die about 8 blocks from the one block, so the respawn on the island doesn't land on the drops, on a barrier floor
    // wide enough that a death's scattered drops can't roll off into the void. Barriers, so nothing else is touched when
    // it's taken away again.
    await s.run('execute in minecraft:oneblock run fill -12 100 -12 12 100 12 minecraft:barrier replace minecraft:air', /Successfully|filled|Changed/)
    await s.run('execute in minecraft:oneblock run tp Ash 6.5 101 -5.5', /Teleported/)
    await s.run('clear Ash', /Removed|No items/)
    await s.run('give Ash dirt 7', /Gave/); await s.run('give Ash stone_axe 1', /Gave/)
    // A respawn point well away from the one block, so the island respawn can't pass by accident.
    await s.run('execute in minecraft:oneblock run spawnpoint Ash -4 101 4', /[Ss]pawn/)
    await sleep(1000)
    check('island death: starting items', count(a, 'dirt') === 7 && count(a, 'stone_axe') === 1)
    const m0 = a.chatLog.length
    await s.run('kill Ash', /Killed/)
    await sleep(4000)
    const w = await where('Ash')
    check('island death: respawned on their island, next to the one block, despite the respawn point', onIsland(w), JSON.stringify(w))
    await heard(a, /back on your island/, 3000, m0).then(() => check('island death: told they\'re back on their island', true)).catch(e => check('island death: told they\'re back on their island', false, e.message))
    check('island death: the items are on the ground, not carried, and the lobby inventory stayed out', !summary(a).dirt && !summary(a).stone_axe && !summary(a).diamond, JSON.stringify(summary(a)))
    // Drops scatter a few blocks, sometimes past six, so count the whole barrier floor: nothing else drops there.
    const n = await itemsNear(0.5, 101, 0.5, 18)
    const probe = async label => { const m = s.mark(); s.cmd('execute as @e[type=item] run data get entity @s'); await sleep(1500); console.log('   ' + label + ':\n' + s.since(m).split('\n').filter(l => /entity data/.test(l)).map(l => '     ' + (l.match(/Pos: \[[^\]]*\]/)?.[0] ?? '') + ' ' + (l.match(/Age: -?\d+s/)?.[0] ?? '') + ' ' + (l.match(/id: "minecraft:[a-z_]+"/)?.[0] ?? '') + ' ' + (l.match(/onevoid:[a-z-]+": [^,}]+/)?.[0] ?? '')).join('\n')) }
    if (process.env.PROBE) await probe('after death')
    check('island death: both items dropped on the island, and no extra copies', n === 2, `${n} item entities`)
    const m = s.mark(); s.cmd('tick sprint 30000'); await s.waitFor(/Sprint completed/, 600000, m)
    if (process.env.PROBE) await probe('after 25 min')
    const n25 = await itemsNear(0.5, 101, 0.5, 18)
    check('island death: items still there after 25 minutes', n25 === n, `${n25} of ${n}`)
    const m2 = s.mark(); s.cmd('tick sprint 7000'); await s.waitFor(/Sprint completed/, 600000, m2)
    const n31 = await itemsNear(0.5, 101, 0.5, 18)
    check('island death: gone after about 30 minutes', n31 === 0, `${n31} left`)
    await s.run('execute in minecraft:oneblock run forceload remove -16 -16 15 15', /./)
    await s.run('execute in minecraft:oneblock run fill -12 100 -12 12 100 12 minecraft:air replace minecraft:barrier', /Successfully|filled|Changed|No blocks/)
    await s.run('spawnpoint Ash', /[Ss]pawn/).catch(() => {})
    a.quit(); await sleep(1000)
  },

  async voidDeath() {
    const a = await bot('Ash')
    await home(a)
    await platform(false)
    await s.run('clear Ash', /Removed|No items/)
    await s.run('give Ash diamond_sword 1', /Gave/); await s.run('give Ash iron_chestplate 1', /Gave/); await s.run('give Ash cobblestone 64', /Gave/)
    await sleep(800)
    const before = meterOf(a)
    const m = a.chatLog.length
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 -75 0.5', /Teleported/)
    await sleep(5000)
    const after = meterOf(a)
    const gain = after - before
    check('void death: meter charged by the agreed values (14 + 16 + about 0.2)', gain > 30 && gain < 30.5, gain.toFixed(3))
    await heard(a, /Void took your load/, 3000, m).then(() => check('void death: told it counted', true)).catch(e => check('void death: told it counted', false, e.message))
    const w = await where('Ash')
    check('void death: respawned on their island, not at the Waycave', onIsland(w), JSON.stringify(w))
    await heard(a, /back on your island/, 3000, m).then(() => check('void death: told they\'re back on their island', true)).catch(e => check('void death: told they\'re back on their island', false, e.message))
    check('void death: arrives empty-handed (the void took it all) and the lobby inventory stayed out', count(a) === 0, JSON.stringify(summary(a)))
    a.quit(); await sleep(1000)
  },

  async throwing() {
    const a = await bot('Ash')
    await home(a)
    await platform(true)
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 101 0.5 0 0', /Teleported/)
    await s.run('clear Ash', /Removed|No items/)
    await s.run('give Ash diamond_sword 1', /Gave/); await s.run('give Ash iron_sword 1', /Gave/); await s.run('give Ash cobblestone 64', /Gave/)
    await sleep(1000)
    // Thrown onto the platform and picked back up: never gone, never counts.
    let m0 = meterOf(a)
    await a.toss(a.registry.itemsByName.diamond_sword.id, null, 1)
    await sleep(1500)
    await s.run('execute in minecraft:oneblock as @e[type=item,limit=1,sort=nearest,x=0,y=101,z=0] at @s run tp Ash ~ ~ ~', /Teleported/)
    await sleep(2000)
    check('throwing: picked back up', count(a, 'diamond_sword') === 1)
    await sleep(3000)
    check('throwing: picking it back up doesn\'t count', meterOf(a) === m0, `${m0} -> ${meterOf(a)}`)
    // Over the edge: counts once, after it's gone.
    await platform(false)
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 101 0.5 0 0', /Teleported/)
    await sleep(800)
    m0 = meterOf(a)
    await a.toss(a.registry.itemsByName.diamond_sword.id, null, 1)
    await sleep(1500)
    check('throwing: not counted while still falling', meterOf(a) === m0)
    await sleep(9000)
    const g = meterOf(a) - m0
    check('throwing: counted once it was gone (diamond sword, 2nd today: 12.6)', Math.abs(g - 12.6) < 0.01, g.toFixed(3))
    m0 = meterOf(a)
    await a.toss(a.registry.itemsByName.iron_sword.id, null, 1)
    await sleep(11000)
    check('throwing: iron sword counted once (4)', Math.abs(meterOf(a) - m0 - 4) < 0.01, (meterOf(a) - m0).toFixed(3))
    // Abuse: a stack of cobblestone.
    m0 = meterOf(a)
    await a.toss(a.registry.itemsByName.cobblestone.id, null, 64)
    await sleep(11000)
    const cg = meterOf(a) - m0
    check('abuse: a stack of cobblestone barely moves it', cg < 0.25, cg.toFixed(3))
    a.quit(); await sleep(1000)
  },

  async otherPlayersItems() {
    const a = await bot('Ash'); const b = await bot('Birch')
    await home(a); await home(b)
    const ints = uuidInts(b.player.uuid)
    const nbt = `{Item:{id:"minecraft:golden_apple",count:1},Thrower:[I;${ints.join(',')}],PickupDelay:0}`
    let ma = meterOf(a), mb = meterOf(b)
    await s.run(`execute in minecraft:oneblock run summon item 0.5 95 0.5 ${nbt}`, /Summoned/)
    await sleep(11000)
    check('abuse: an item thrown by another player charges only them', meterOf(a) === ma && Math.abs(meterOf(b) - mb - 6) < 0.01, `Ash +${(meterOf(a) - ma).toFixed(2)}, Birch +${(meterOf(b) - mb).toFixed(2)}`)
    // Birch's item, picked up by Ash and thrown in by Ash: Ash's.
    await platform(true)
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 101 0.5 0 0', /Teleported/)
    await s.run(`execute in minecraft:oneblock run summon item 0.5 101.2 0.5 ${nbt}`, /Summoned/)
    await sleep(2000)
    check('abuse: Ash picked up Birch\'s apple', count(a, 'golden_apple') === 1)
    await platform(false)
    ma = meterOf(a); mb = meterOf(b)
    await a.toss(a.registry.itemsByName.golden_apple.id, null, 1)
    await sleep(11000)
    check('abuse: thrown by Ash, it charges Ash, not Birch', Math.abs(meterOf(a) - ma - 6) < 0.01 && meterOf(b) === mb, `Ash +${(meterOf(a) - ma).toFixed(2)}, Birch +${(meterOf(b) - mb).toFixed(2)}`)
    a.quit(); b.quit(); await sleep(1000)
  },

  async commands() {
    const a = await bot('Ash')
    await home(a)
    const before = await where('Ash')
    const m = a.chatLog.length
    a.chat('/ob j')
    await heard(a, /No commands here/, 5000, m).then(() => check('commands: players are told /ob isn\'t a command here', true)).catch(e => check('commands: players are told /ob isn\'t a command here', false, e.message))
    a.chat('/oneblock:oneblock visit Birch')
    await sleep(1500)
    const after = await where('Ash')
    check('commands: /ob did nothing', Math.hypot(after.x - before.x, after.z - before.z) < 1 && after.dim === before.dim)
    const roots = a.rootCommands.filter(c => /^(oneblock:)?(ob|oneblock)/.test(c))
    check('commands: /ob hidden from the client\'s command list', a.rootCommands.length > 0 && roots.length === 0, `${a.rootCommands.length} commands sent; OneBlock ones: ${JSON.stringify(roots)}`)
    await s.run('lp user Ash permission set onevoid.oneblock-commands true', /Set|already/)
    await sleep(1000)
    const m2 = a.chatLog.length
    a.chat('/ob help')
    await sleep(1500)
    check('commands: an admin can still use /ob', !a.chatLog.slice(m2).some(l => /No commands here/.test(l)), a.chatLog.slice(m2).join(' | ').slice(0, 200))
    await s.run('lp user Ash permission unset onevoid.oneblock-commands', /Unset|does not have/)
    a.quit(); await sleep(1000)
  },

  async payouts() {
    const a = await bot('Ash')
    await home(a)
    await platform(true)
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 101 0.5 0 0', /Teleported/)
    await sleep(800)
    // The menu: three choices, a click to choose and a second to confirm.
    await s.run('onevoid offer Ash featherfall void-safe bountiful-block', /offered/)
    let w = window(a); a.chat('/onevoid reward'); const menu = await w
    const names = [11, 13, 15].map(i => JSON.stringify(menu.slots[i]?.customName ?? '').match(/"text":\{"type":"string","value":"([^"]+)"/g)?.map(x => x.split('"').at(-2)).join(' ') ?? '')
    check('payouts: menu offers three rewards', names.filter(Boolean).length === 3, names.join(' | ').slice(0, 200))
    await click(a, 11)
    let p = await effects('Ash')
    check('payouts: one click only chooses, it doesn\'t take', !/slow_falling/.test(p))
    a.closeWindow(a.currentWindow ?? menu); await sleep(500)
    // Featherfall, by the menu.
    await takeReward(a, 'featherfall')
    p = await effects('Ash')
    check('payouts: featherfall gives slow falling', /slow_falling/.test(p), p.slice(0, 120))
    // Void-safe.
    await takeReward(a, 'void-safe')
    await s.run('clear Ash', /Removed|No items/); await s.run('give Ash emerald 3', /Gave/)
    await platform(false)
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 60 0.5', /Teleported/)
    await sleep(3000)
    let pos = await where('Ash')
    check('payouts: void-safe lifts a falling player back to the island', pos.dim === 'minecraft:oneblock' && pos.y > 99, JSON.stringify(pos))
    check('payouts: void-safe keeps what they carry', count(a, 'emerald') === 3)
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 -80 0.5', /Teleported/)
    await sleep(3000)
    pos = await where('Ash')
    check('payouts: void-safe also catches a drop straight into the void', pos.dim === 'minecraft:oneblock' && pos.y > 99, JSON.stringify(pos))
    // Bountiful block: the one block drops double.
    await platform(true)
    await takeReward(a, 'bountiful-block')
    await s.run('execute in minecraft:oneblock run tp Ash 1.5 101 0.5', /Teleported/)
    await s.run('execute in minecraft:oneblock run setblock 0 100 0 minecraft:dirt', /Changed/)
    await s.run('clear Ash', /Removed|No items/); await s.run('give Ash diamond_shovel 1', /Gave/)
    await sleep(800)
    await a.equip(a.registry.itemsByName.diamond_shovel.id, 'hand')
    const before = count(a, 'dirt')
    try { await a.dig(a.blockAt(new (await import('vec3')).Vec3(0, 100, 0)), true) } catch (e) { console.log('   dig:', e.message) }
    await sleep(2500)
    await s.run('execute in minecraft:oneblock as @e[type=item,distance=..8,x=0,y=101,z=0] run tp @s Ash', /Teleported|No entity/).catch(() => {})
    await sleep(2500)
    check('payouts: bountiful block drops double', count(a, 'dirt') - before === 2, `${count(a, 'dirt') - before} dirt`)
    // Ending on time: featherfall was 1 minute.
    await heard(a, /Featherfall has worn off/, 70000).then(() => check('payouts: featherfall ends on time, and says so', true)).catch(e => check('payouts: featherfall ends on time, and says so', false, e.message))
    p = await effects('Ash')
    check('payouts: slow falling gone', !/slow_falling/.test(p), p.slice(0, 100))
    await heard(a, /Void-safe has worn off/, 30000).then(() => check('payouts: void-safe ends', true)).catch(e => check('payouts: void-safe ends', false, e.message))
    // The void gives back. Give it two swords first; the test config makes the chance 1 in 1.
    await platform(false)
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 101 0.5 0 0', /Teleported/)
    await s.run('give Ash golden_sword 1', /Gave/); await s.run('give Ash stone_sword 1', /Gave/); await sleep(800)
    await a.toss(a.registry.itemsByName.golden_sword.id, null, 1); await a.toss(a.registry.itemsByName.stone_sword.id, null, 1)
    await sleep(11000)
    await platform(true)
    // First the losing side. The odds go to 1 in 100 for this one take (the most the config allows), so it
    // loses 99 times in 100. A win here is reported as such, not as a pass.
    const cfg = s.path('plugins/OneVoid/config.yml')
    writeFileSync(cfg, readFileSync(cfg, 'utf8').replace('    one-in: 1\n', '    one-in: 100\n'))
    await s.run('onevoid reload', /OneVoid/); await sleep(500)
    await s.run('onevoid meter Ash 0', /meter is now/)
    const lossBefore = count(a)
    await takeReward(a, 'void-gives-back')
    const lost = a.chatLog.some(l => /Void kept your gear/.test(l))
    if (!lost) check('payouts: "not this time" (the 1 in 100 win came up; run it again)', false)
    else {
      check('payouts: "not this time" says so and gives nothing', count(a) === lossBefore, `${count(a) - lossBefore} items`)
      check('payouts: "not this time" starts the meter again 25% full', Math.abs(meterOf(a) - 25) < 0.01, `meter ${meterOf(a)}`)
    }
    writeFileSync(cfg, readFileSync(cfg, 'utf8').replace('    one-in: 100\n', '    one-in: 1\n'))
    await s.run('onevoid reload', /OneVoid/); await sleep(500)
    // Then the winning side, with the same gear: after a loss it's still there for another try.
    const gearBefore = count(a)
    await takeReward(a, 'void-gives-back')
    await sleep(1500)
    const inv = await invData('Ash')
    const back = count(a) - gearBefore
    check('payouts: the void gives back half the sacrificed gear', back >= 1, `${back} items back; chat: ${a.chatLog.filter(l => /gives back/.test(l)).slice(-1)}`)
    const over = [...inv.matchAll(/"minecraft:([a-z_]+)": (\d+)/g)].some(([, e, l]) => +l > ({ sharpness: 5, protection: 4, unbreaking: 3, efficiency: 5, smite: 5, bane_of_arthropods: 5, looting: 3, fire_aspect: 2, knockback: 2, sweeping_edge: 3, fortune: 3, projectile_protection: 4, blast_protection: 4, fire_protection: 4, thorns: 3 }[e] ?? 99))
    check('payouts: each returned item has an enchantment past the usual most', over && /Void-touched/.test(inv), inv.match(/enchantments[^\]]{0,160}/)?.[0])
    a.quit(); await sleep(1000)
  },

  async travelAndTeams() {
    const a = await bot('Ash'); const b = await bot('Birch'); const c = await bot('Cedar'); const d = await bot('Dell')
    for (const [n, circle] of [['Ash', 'kids'], ['Birch', 'kids'], ['Dell', 'kids'], ['Cedar', 'adults']])
      await s.run(`lp user ${n} permission set posse.circle.${circle} true`, /Set|already/)
    await sleep(1500)
    await home(a); await home(b); await home(c)
    await platform(true)
    const birchBell = await bellOf('Birch'), cedarBell = await bellOf('Cedar')
    const bPos = await where('Birch'), cPos = await where('Cedar')
    await s.run(`execute in minecraft:oneblock run tp Birch ${birchBell.x + 0.5} ${birchBell.y} ${birchBell.z + 2.5}`, /Teleported/)
    await s.run(`execute in minecraft:oneblock run tp Cedar ${cedarBell.x + 0.5} ${cedarBell.y} ${cedarBell.z + 2.5}`, /Teleported/)
    await sleep(1500)
    // Both owners open visits from their bell's menu.
    for (const [bb, bell] of [[b, birchBell], [c, cedarBell]]) {
      const m = await sneakRing(bb, bell)
      check(`travel: ${bb.username}'s sneak-ring opens the island menu`, /Your island/.test(titleOf(m)), titleOf(m))
      await click(bb, 12)
      await sleep(500)
      bb.closeWindow(bb.currentWindow ?? m)
    }
    await sleep(500)
    // A kid with island travel sees the kid's island, never the adult's.
    await takeReward(a, 'island-travel')
    await sleep(800)
    const menu = a.currentWindow
    const listed = (menu?.slots ?? []).slice(0, 27).filter(Boolean).map(i => JSON.stringify(i.customName ?? i.name))
    check('travel: a kid sees a kid\'s open island', listed.some(n => /Birch/.test(n)), listed.join(' '))
    check('travel: a kid never sees an adult\'s island', !listed.some(n => /Cedar/.test(n)))
    await click(a, listed.findIndex(n => /Birch/.test(n)))
    await sleep(3000)
    let pos = await where('Ash')
    check('travel: visiting Birch\'s island', Math.hypot(pos.x - bPos.x, pos.z - bPos.z) < 20, JSON.stringify(pos))
    await heard(b, /Ash.*is visiting your island/, 4000).then(() => check('travel: the owner is told', true)).catch(e => check('travel: the owner is told', false, e.message))
    // Look, don't take. The owner drops an apple at the visitor's feet and steps away: the visitor mustn't pick it up.
    // Control: an apple the visitor drops themselves comes back to them.
    const goldApples = () => count(a, 'golden_apple')
    const before0 = goldApples()
    // A OneBlock island is one block wide, so a drop would fall into the void: a barrier floor for this check only.
    const fp = await where('Ash'), fx = Math.floor(fp.x), fz = Math.floor(fp.z), fy = Math.floor(fp.y) - 1
    await s.run(`execute in minecraft:oneblock run fill ${fx - 3} ${fy} ${fz - 3} ${fx + 3} ${fy} ${fz + 3} barrier keep`, /filled|No blocks/i)
    await s.run('give Birch golden_apple 1', /Gave/)
    await s.run('execute in minecraft:oneblock run tp Birch Ash', /Teleported/)
    await sleep(800)
    await holds(b, 'golden_apple')
    await b.look(0, -Math.PI / 2, true)
    await b.toss(b.registry.itemsByName.golden_apple.id, null, 1)
    // The bell is close by: as a spectator the owner can't take their own apple back while the visitor stands on it.
    await s.run('gamemode spectator Birch', /Set|game mode/i)
    await s.run(`execute in minecraft:oneblock run tp Birch ${birchBell.x + 0.5} ${birchBell.y} ${birchBell.z + 2.5}`, /Teleported/)
    await sleep(1500)
    // A throw lands a block or two away; put the apple right at the visitor's feet, within pickup reach.
    await s.run(`execute in minecraft:oneblock as @e[type=item,x=${fx},y=${fy},z=${fz},distance=..6] run tp @s Ash`, /Teleported/)
    await sleep(4000)
    const ap = await where('Ash')
    const lying = await s.run(`execute in minecraft:oneblock positioned ${ap.x} ${ap.y} ${ap.z} if entity @e[type=item,distance=..3]`, /Test (passed|failed)/)
    check('travel: a visitor can\'t pick up what the owner dropped', goldApples() === before0 && /passed/.test(lying), `Ash apples ${before0} -> ${goldApples()}, item still there: ${/passed/.test(lying)}`)
    await s.run('gamemode survival Birch', /Set|game mode/i)
    await s.run('give Ash golden_apple 1', /Gave/)
    await sleep(800)
    const mine = goldApples()
    await holds(a, 'golden_apple')
    await a.look(0, -Math.PI / 2, true)
    await a.toss(a.registry.itemsByName.golden_apple.id, null, 1)
    await sleep(1500)
    await s.run(`execute in minecraft:oneblock as @e[type=item,x=${fx},y=${fy},z=${fz},distance=..6] run tp @s Ash`, /Teleported/)
    await sleep(4000)
    check('travel: control: a visitor picks their own drop back up', goldApples() === mine, `Ash apples ${mine} -> after toss and wait ${goldApples()}`)
    await s.run(`execute in minecraft:oneblock run kill @e[type=item,x=${fx},y=${fy},z=${fz},distance=..6]`, /Killed|No entity/i)
    await s.run(`execute in minecraft:oneblock run fill ${fx - 3} ${fy} ${fz - 3} ${fx + 3} ${fy} ${fz + 3} air replace barrier`, /filled|No blocks/i)
    // Look, don't touch.
    const target = a.blockAt(new (await import('vec3')).Vec3(Math.floor(bPos.x), 100, Math.floor(bPos.z)))
    const kind = target?.name
    try { await a.dig(target, true) } catch {}
    await sleep(1000)
    const still = a.blockAt(target.position)?.name
    const server = await isBlock(target.position.x, 100, target.position.z, 'minecraft:air')
    check('travel: a visitor can\'t break blocks (server\'s view)', !server && kind !== 'air', `bot saw ${kind} -> ${still}; server air: ${server}`)
    // The owner sends visitors home.
    const m = await sneakRing(b, birchBell)
    await click(b, 13)
    await sleep(3000)
    pos = await where('Ash')
    check('travel: the owner can send visitors home', Math.hypot(pos.x, pos.z) < 20, JSON.stringify(pos))
    // An adult with travel never sees kids' islands.
    await takeReward(c, 'island-travel')
    await sleep(800)
    const cm = c.currentWindow
    const cl = (cm?.slots ?? []).slice(0, 27).filter(Boolean).map(i => JSON.stringify(i.customName ?? i.name))
    check('travel: an adult never sees kids\' islands', !cl.some(n => /Birch|Ash/.test(n)), cl.join(' '))
    c.closeWindow(c.currentWindow ?? cm)
    // Travel ends by itself (1 minute in the test config).
    await takeReward(a, 'island-travel')
    await sleep(800)
    const tm = a.currentWindow
    const ti = (tm?.slots ?? []).slice(0, 27).findIndex(x => x && /Birch/.test(JSON.stringify(x.customName ?? x.name)))
    if (ti >= 0) await click(a, ti)
    await sleep(2500)
    pos = await where('Ash')
    const away = Math.hypot(pos.x - bPos.x, pos.z - bPos.z) < 20
    await heard(a, /Island travel has ended/, 70000).then(() => check('travel: ends by itself and comes home', true)).catch(e => check('travel: ends by itself and comes home', false, e.message))
    await sleep(2500)
    pos = await where('Ash')
    check('travel: home after it ended', Math.hypot(pos.x, pos.z) < 20 && away, JSON.stringify({ pos, wasAway: away }))
    // Teams: Birch invites Dell, a kid who has no island yet, from the bell menu.
    await s.run('give Dell apple 3', /Gave/)
    console.log('   Dell with the apples:', JSON.stringify(await where('Dell')))
    await sleep(500)
    const im = await sneakRing(b, birchBell)
    await click(b, 14)
    const picker = await window(b).catch(() => b.currentWindow)
    const people = (picker?.slots ?? []).slice(0, 27).map(x => x ? JSON.stringify(x.customName ?? x.name) : '')
    check('teams: an adult isn\'t offered as a kid\'s teammate', !people.some(n => /Cedar/.test(n)), people.filter(Boolean).join(' '))
    const di = people.findIndex(n => /Dell/.test(n))
    check('teams: a kid in the same circle can be invited', di >= 0)
    if (di >= 0) await click(b, di)
    await heard(d, /Birch.*invites you/, 5000).then(() => check('teams: the invite arrives, with buttons', true)).catch(e => check('teams: the invite arrives, with buttons', false, e.message))
    d.chat('/onevoid team accept Birch')
    await sleep(4000)
    pos = await where('Dell')
    check('teams: Dell joined Birch\'s island', pos.dim === 'minecraft:oneblock' && Math.hypot(pos.x - bPos.x, pos.z - bPos.z) < 20, JSON.stringify(pos))
    const dellBell = await bellOf('Dell')
    check('teams: same island, same bell', dellBell && dellBell.x === birchBell.x && dellBell.z === birchBell.z)
    // Out by the shared bell; the lobby apples are still in the lobby.
    await s.run(`execute in minecraft:oneblock run tp Dell ${birchBell.x + 0.5} ${birchBell.y} ${birchBell.z + 2.5}`, /Teleported/)
    await sleep(1000)
    console.log('   Dell before the bell:', JSON.stringify(await where('Dell')), JSON.stringify(summary(d)))
    await ring(d, birchBell, 3)
    await sleep(3000)
    const out = await where('Dell')
    // Read what the server holds, not the bot's view, which can lag behind an inventory swap.
    let apples = 0
    for (let i = 0; i < 5 && apples !== 3; i++) {
      apples = [...(await invData('Dell')).matchAll(/\{[^{}]*"minecraft:apple"[^{}]*\}/g)].reduce((n, m) => n + +(m[0].match(/count: (\d+)/)?.[1] ?? 1), 0)
      if (apples !== 3) await sleep(1000)
    }
    check('teams: a teammate rings the shared bell to leave, and the lobby inventory is intact', atLanding(out) && apples === 3, JSON.stringify({ out, apples, bot: summary(d) }))
    for (const x of [a, b, c, d]) x.quit()
    await sleep(1000)
  },

  async crashes() {
    // A crash right after an island death. The lobby inventory is set here, so this test also passes on its own.
    let a = await bot('Ash')
    // Earlier tests can leave Ash on an island, where a give would land in the island inventory: empty it, go back to the lobby, then give.
    await s.run('clear Ash', /Removed|No items/)
    await s.run('execute in minecraft:overworld run tp Ash 0.5 -59 3.5', /Teleported/); await sleep(1500)
    await s.run('clear Ash', /Removed|No items/); await s.run('give Ash diamond 5', /Gave/)
    await sleep(500)
    await home(a)
    await platform(true)
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 101 0.5', /Teleported/)
    // Items left on the island by earlier tests (gear from a payout, say) must not be counted as this test's gold.
    await s.run('execute in minecraft:oneblock run kill @e[type=item,x=0,y=101,z=0,distance=..16]', /Killed|No entity/).catch(() => {})
    await s.run('clear Ash', /Removed|No items/); await s.run('give Ash gold_ingot 9', /Gave/)
    await sleep(1000)
    await s.run('kill Ash', /Killed/)
    await sleep(1000)
    await s.kill9()
    await s.start()
    await s.run('execute in minecraft:oneblock run forceload add -16 -16 15 15', /./)
    await sleep(2000)
    a = await bot('Ash')
    await sleep(2000)
    // Counts gold ingots, on the ground and carried, so anything else lying there can't pass for the drop.
    const n = await goldNear(0.5, 101, 0.5, 8)
    // Since D431 the death respawns on the island, so after the crash Ash may be back in OneBlock, where the bot's
    // inventory is the OneBlock one. The lobby inventory is checked here only if Ash is in the lobby, and again after
    // the bell below either way.
    const inOneBlock = (await where('Ash')).dim === 'minecraft:oneblock'
    const lobby = summary(a)
    // Respawned on the island, Ash can pick the drop up before the crash: then it's in the OneBlock inventory instead.
    const carried = inOneBlock ? count(a, 'gold_ingot') : 0
    await gate('Ash'); await sleep(1500)
    // Back on the island the bot may land on its own drop and pick it up, so count both: nine gold in all, once.
    const left = await goldNear(0.5, 101, 0.5, 8)
    const gold = count(a, 'gold_ingot') + left
    check('crash after a death: no duplicate, no loss', n + carried === 9 && gold === 9 && (inOneBlock || lobby.diamond === 5), `gold on island before: ${n}, carried before: ${carried}, on island after: ${left}, OneBlock inventory: ${JSON.stringify(summary(a))}, ${inOneBlock ? 'back in OneBlock after the restart' : 'lobby: ' + JSON.stringify(lobby)}`)
    await sleep(3000)
    const settled = count(a, 'gold_ingot') + await goldNear(0.5, 101, 0.5, 8)
    check('crash after a death: still nine gold a few seconds later', settled === 9, `${settled} gold, inventory ${JSON.stringify(summary(a))}`)
    // Pick the drop up, as a player would, before leaving by the bell.
    await s.run('execute in minecraft:oneblock as @e[type=item,x=0,y=101,z=0,distance=..8] run tp @s Ash', /Teleported|No entity/).catch(() => {})
    await sleep(2000)
    // A crash right after the way bell.
    await s.run('give Ash iron_ingot 4', /Gave/)
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 101 0.5', /Teleported/)
    await sleep(1200)
    await ring(a, await bellOf('Ash'), 3)
    await sleep(1500)
    await s.kill9(); await s.start(); await sleep(2000)
    a = await bot('Ash'); await sleep(1500)
    const where1 = await where('Ash'), lobby2 = summary(a)
    await gate('Ash'); await sleep(1500)
    // The nine gold picked up after the first crash came out by the bell. It must not also be back on the island.
    await sleep(2000)
    const goldAll = count(a, 'gold_ingot') + await goldNear(0.5, 101, 0.5, 8)
    check('crash after the way bell: items picked up before leaving aren\'t back on the island', goldAll === settled, `${goldAll} gold now, ${settled} before`)
    check('crash after the way bell: at the station, nothing duplicated or lost', atLanding(where1) && lobby2.diamond === 5 && !lobby2.iron_ingot && count(a, 'iron_ingot') === 4,
      `${where1.dim}, lobby ${JSON.stringify(lobby2)}, OneBlock ${JSON.stringify(summary(a))}`)
    // A crash in the middle of a payout: "the void gives back" with one-in 1.
    await s.run('clear Ash', /Removed|No items/)
    await s.run('give Ash netherite_sword 1', /Gave/); await sleep(500)
    await platform(false)
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 101 0.5 0 0', /Teleported/); await sleep(500)
    await a.toss(a.registry.itemsByName.netherite_sword.id, null, 1)
    await sleep(11000)
    await s.run('onevoid offer Ash void-gives-back', /offered/)
    const w = window(a); a.chat('/onevoid reward'); await w
    await click(a, 11); await a.clickWindow(11, 0, 0)
    await sleep(150)
    await s.kill9(); await s.start(); await sleep(2000)
    a = await bot('Ash'); await sleep(1500)
    await home(a); await sleep(3000)
    const gear = a.inventory.items().filter(i => /sword|chestplate/.test(i.name)).length
    const file = readFileSync(s.path(`plugins/OneVoid/players/${a.player.uuid}.yml`), 'utf8')
    check('crash mid-payout: the returned gear arrives exactly once', gear === 1 && !/deliveries:\s*\n\s+\S/.test(file), `${gear} pieces; ${JSON.stringify(summary(a))}`)
    a.quit(); await sleep(1000)
  },

  async restarts() {
    let a = await bot('Ash')
    await home(a)
    await s.run('onevoid meter Ash 40', /meter is now/)
    await takeReward(a, 'featherfall').catch(() => {})
    await s.run('onevoid meter Ash 40', /meter is now/)
    const bell = await bellOf('Ash')
    a.quit(); await sleep(1000)
    await s.stop(); await s.start(); await sleep(2000)
    a = await bot('Ash'); await sleep(2500)
    check('restart: meter kept', Math.abs(meterOf(a) - 40) < 0.01, String(meterOf(a)))
    const b2 = await bellOf('Ash')
    check('restart: way bell kept', b2 && b2.x === bell.x && b2.z === bell.z && await isBlock(b2.x, b2.y, b2.z, 'minecraft:bell'))
    const p = await effects('Ash')
    check('restart: a running power carries on with the time it had left', /slow_falling/.test(p), p.slice(0, 120))
    a.quit(); await sleep(1000)
  },

  async wayBell() {
    const a = await bot('Ash')
    await sleep(1000)
    let w = await where('Ash')
    if (w.dim !== 'minecraft:oneblock') { await gate('Ash'); w = await where('Ash') }
    const bell = await bellOf('Ash')
    await s.run('give Ash dirt 10', /Gave/); await s.run('give Ash iron_sword 1', /Gave/)
    await s.run('xp set Ash 7 levels', /./); await s.run('effect give Ash minecraft:hunger 5 50', /./)
    await s.run('damage Ash 5', /./)
    await sleep(5500)
    const before = { inv: summary(a), xp: a.experience.level, hp: Math.round(a.health), food: a.food }
    // Things that must do nothing.
    const start = await where('Ash')
    await ring(a, bell, 1)
    await sleep(7000)
    check('way bell: one ring does nothing', (await where('Ash')).dim === 'minecraft:oneblock')
    await ring(a, bell, 2, 7000) // two rings, too far apart
    await sleep(1000)
    check('way bell: two slow rings do nothing', (await where('Ash')).dim === 'minecraft:oneblock')
    a.swingArm(); try { await a.dig(a.blockAt(new (await import('vec3')).Vec3(bell.x, bell.y, bell.z)), true) } catch {}
    await sleep(1000)
    check('way bell: hitting it does nothing and it survives', (await where('Ash')).dim === 'minecraft:oneblock' && await isBlock(bell.x, bell.y, bell.z, 'minecraft:bell'))
    // Stand aside on a pillar so the blast doesn't drop the bot into the void, then put the island back.
    await s.run('execute in minecraft:oneblock run setblock 8 100 8 minecraft:obsidian', /Changed|Could not/)
    await s.run('execute in minecraft:oneblock run tp Ash 8.5 101 8.5', /Teleported/)
    await sleep(1000)
    await s.run(`execute in minecraft:oneblock run summon tnt ${bell.x} ${bell.y + 1} ${bell.z} {fuse:1}`, /Summoned/)
    await sleep(3000)
    await s.run('execute in minecraft:oneblock run setblock 0 100 0 minecraft:grass_block', /Changed|Could not/)
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 101 0.5', /Teleported/)
    await sleep(1500)
    check('way bell: survives an explosion', await isBlock(bell.x, bell.y, bell.z, 'minecraft:bell') && await isBlock(bell.x, bell.y - 1, bell.z, 'minecraft:crying_obsidian'))
    check('way bell: explosion didn\'t send anyone anywhere', (await where('Ash')).dim === 'minecraft:oneblock')
    // Health may have dropped from the TNT; record what it is now.
    await sleep(500)
    const mid = { inv: summary(a), xp: a.experience.level, hp: Math.round(a.health), food: a.food }
    // Ring from a spot of its own, so coming back to the island's centre wouldn't pass by accident.
    await s.run('execute in minecraft:oneblock run setblock 2 100 0 minecraft:stone', /Changed|Could not/)
    await s.run('execute in minecraft:oneblock run tp Ash 2.5 101 0.5 90 0', /Teleported/)
    await sleep(1500)
    const spot = await where('Ash')
    await ring(a, bell, 3)
    await sleep(3000)
    const out = await where('Ash')
    check('way bell: three rings go to the Waycave', atLanding(out), JSON.stringify(out))
    check('way bell: lobby inventory there', summary(a).diamond === 5 && !summary(a).dirt, JSON.stringify(summary(a)))
    await gate('Ash')
    await sleep(1500)
    const back = await where('Ash')
    check('way bell: back where the bell was rung', back.dim === 'minecraft:oneblock' && Math.hypot(back.x - spot.x, back.z - spot.z) < 0.6 && Math.abs(back.y - spot.y) < 0.6, JSON.stringify({ back, spot }))
    const after = { inv: summary(a), xp: a.experience.level, hp: Math.round(a.health), food: a.food }
    check('way bell: same inventory, XP, health and hunger', JSON.stringify(after) === JSON.stringify(mid), JSON.stringify({ mid, after }))
    // D431: after a bell trip and back, a void death respawns on the island, not at the Waycave.
    const m = a.chatLog.length
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 -75 0.5', /Teleported/)
    await sleep(6000)
    const died = await where('Ash')
    check('way bell: after a bell trip and back, a void death respawns on the island', onIsland(died), JSON.stringify(died))
    await heard(a, /back on your island/, 3000, m).then(() => check('way bell: and says so', true)).catch(e => check('way bell: and says so', false, e.message))
    // Something moves the player off the island right after the respawn (played here by the console within the first
    // tick or two). OneVoid must still end with them on their island, and say so in the console.
    await s.run('execute in minecraft:oneblock run tp Ash 2.5 101 0.5', /Teleported/)
    const mark = s.mark()
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 -75 0.5', /Teleported/)
    await new Promise(res => { a.once('spawn', res); setTimeout(res, 8000) })
    s.cmd('execute in minecraft:oneblock run tp Ash 2.5 101 0.5')
    await sleep(3000)
    const moved = await where('Ash')
    check('way bell: if another plugin moves them after the respawn, OneVoid puts them back on the island', onIsland(moved), JSON.stringify(moved))
    check('way bell: and the console says what happened', /Something moved Ash away from their island after their respawn/.test(s.since(mark)))
    // The bell is still the way out, after all that.
    await s.run('execute in minecraft:oneblock run tp Ash 2.5 101 0.5 90 0', /Teleported/)
    await sleep(1500)
    await ring(a, bell, 3)
    await sleep(3000)
    const out2 = await where('Ash')
    check('way bell: after deaths, three rings still go to the Waycave', atLanding(out2), JSON.stringify(out2))
    a.quit(); await sleep(1000)
  },

  /**
   * K1029 (2026-12-03): the loop seen on a real server. Multiverse-Inventories, set up as there (the last_location
   * share with apply-last-location-for-all-teleports), had remembered where a player died in the void, and put them
   * back there after the gate's trip in, so they died again and again.
   */
  async returnAfterDeath() {
    const a = await bot('Ash')
    await home(a)
    await platform(true)
    const bell = await bellOf('Ash')
    await s.run('execute in minecraft:oneblock run setblock 2 100 0 minecraft:stone', /Changed|Could not/)
    await s.run('execute in minecraft:oneblock run tp Ash 2.5 101 0.5 90 0', /Teleported/)
    await sleep(1500)
    // A void death, the bell out, and the gate back in: back at the bell spot, standing, alive.
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 -75 0.5', /Teleported/)
    await sleep(5000)
    check('return after a death: the void death respawned them on the island', onIsland(await where('Ash')), JSON.stringify(await where('Ash')))
    await s.run('execute in minecraft:oneblock run tp Ash 2.5 101 0.5 90 0', /Teleported/)
    await sleep(1500)
    await ring(a, bell, 3)
    await sleep(3000)
    check('return after a death: the bell took them to the Waycave', atLanding(await where('Ash')), JSON.stringify(await where('Ash')))
    let mark = s.mark()
    await gate('Ash')
    await sleep(4000)
    let back = await where('Ash')
    check('return after a death: the gate puts them back where they rang the bell, not in the void', back.dim === 'minecraft:oneblock' && Math.hypot(back.x - 2.5, back.z - 0.5) < 0.6 && back.y > 100.5 && back.y < 101.5, JSON.stringify(back))
    check('return after a death: and they didn\'t die again', !diedLine('Ash').test(s.since(mark)))

    // Now Multiverse-Inventories as on the real server, with a spot in the void already saved for the OneBlock world:
    // what 0.4.0's respawn at the Waycave left behind. Saved here by moving Ash out of the world from below its floor.
    const cfg = s.path('plugins/Multiverse-Inventories/config.yml')
    const original = readFileSync(cfg, 'utf8')
    let live = original.replace(/apply-last-location-for-all-teleports: false/, 'apply-last-location-for-all-teleports: true')
      .replace(/active-optional-shares:[^\n]*\n(?:\s*- [^\n]*\n)*/, 'active-optional-shares:\n  - last_location\n')
    if (!/apply-last-location-for-all-teleports: true/.test(live) || !/- last_location/.test(live)) throw new Error('Multiverse-Inventories config has changed shape:\n' + original.slice(0, 1500))
    writeFileSync(cfg, live)
    await s.run('mvinv reload', /[Rr]eload/)
    await sleep(1000)
    try {
      await s.run('execute in minecraft:oneblock run tp Ash 0.5 -100 0.5', /Teleported/)
      await s.run('execute in minecraft:overworld run tp Ash 0.5 -59 3.5', /Teleported/)
      await sleep(2000)
      mark = s.mark()
      const m = a.chatLog.length
      await gate('Ash')
      await sleep(4000)
      back = await where('Ash')
      check('return after a death (live Multiverse set-up): Multiverse-Inventories tried to put them in the void, and OneVoid stopped it', /A teleport would have put Ash below the OneBlock world's floor/.test(s.since(mark)), s.since(mark).split('\n').filter(l => /OneVoid|Ash/.test(l)).slice(-4).join(' / '))
      check('return after a death (live Multiverse set-up): they land on their island, not in the void', onIsland(back), JSON.stringify(back))
      await heard(a, /would have dropped you into the void/, 3000, m).then(() => check('return after a death (live Multiverse set-up): told what happened', true)).catch(e => check('return after a death (live Multiverse set-up): told what happened', false, e.message))
      await sleep(3000)
      check('return after a death (live Multiverse set-up): no death followed', !diedLine('Ash').test(s.since(mark)) && (await where('Ash')).y > 100)
      // The bell still goes to the Waycave with that set-up. Multiverse-Inventories may then move them on to their last
      // spot there, which with the real Waycave is the step by the gate, so this checks the world, not the exact spot.
      await s.run('execute in minecraft:oneblock run tp Ash 2.5 101 0.5 90 0', /Teleported/)
      await sleep(1500)
      await ring(a, bell, 3)
      await sleep(3000)
      const out = await where('Ash')
      check('return after a death (live Multiverse set-up): the bell still goes to the Waycave', out.dim === LANDING.dim, JSON.stringify(out))
    } finally {
      writeFileSync(cfg, original)
      await s.run('mvinv reload', /[Rr]eload/).catch(() => {})
    }
    a.quit(); await sleep(1000)
  },

  /**
   * K1029: the loop seen live was five deaths in a row. With Multiverse-Inventories set up as on the real server, die
   * five times running (void, void, a plain kill, void, void), and after each: one death only, respawned on the island,
   * still alive a few seconds later. Between deaths the bell goes out and the gate comes back in, which is the path that
   * looped before, and that trip must land on the island too, with no death.
   */
  async deathsInARow() {
    const a = await bot('Ash')
    await home(a)
    await platform(true)
    const bell = await bellOf('Ash')
    await s.run('execute in minecraft:oneblock run setblock 2 100 0 minecraft:stone', /Changed|Could not/)
    const cfg = s.path('plugins/Multiverse-Inventories/config.yml')
    const original = readFileSync(cfg, 'utf8')
    const live = original.replace(/apply-last-location-for-all-teleports: false/, 'apply-last-location-for-all-teleports: true')
      .replace(/active-optional-shares:[^\n]*\n(?:\s*- [^\n]*\n)*/, 'active-optional-shares:\n  - last_location\n')
    if (!/apply-last-location-for-all-teleports: true/.test(live) || !/- last_location/.test(live)) throw new Error('Multiverse-Inventories config has changed shape:\n' + original.slice(0, 1500))
    writeFileSync(cfg, live)
    await s.run('mvinv reload', /[Rr]eload/)
    await sleep(1000)
    const deaths = log => (log.match(new RegExp(diedLine('Ash').source, 'g')) ?? []).length
    let kept = 0, tripsOk = 0
    try {
      for (const [i, how] of ['void', 'void', 'kill', 'void', 'void'].entries()) {
        const n = i + 1
        await s.run('clear Ash', /Removed|No items/)
        await s.run('execute in minecraft:oneblock run tp Ash 2.5 101 0.5 90 0', /Teleported/)
        await sleep(1000)
        let mark = s.mark()
        if (how === 'void') await s.run('execute in minecraft:oneblock run tp Ash 0.5 -75 0.5', /Teleported/)
        else await s.run('kill Ash', /Killed/)
        await sleep(5000)
        let w = await where('Ash')
        const once = deaths(s.since(mark)) === 1
        if (onIsland(w) && once) kept++
        else check(`deaths in a row: death ${n} (${how}) respawned on the island, once`, false, `${JSON.stringify(w)} deaths=${deaths(s.since(mark))}`)
        // Out by the bell and back in by the gate: the trip that looped on the real server.
        await s.run('execute in minecraft:oneblock run tp Ash 2.5 101 0.5 90 0', /Teleported/)
        await sleep(1500)
        mark = s.mark()
        await ring(a, bell, 3)
        await sleep(3000)
        const out = await where('Ash')
        await gate('Ash')
        await sleep(4000)
        w = await where('Ash')
        const safe = w.dim === 'minecraft:oneblock' && w.y > 100.5 && w.y < 102.5 && deaths(s.since(mark)) === 0
        if (out.dim === LANDING.dim && safe) tripsOk++
        else check(`deaths in a row: after death ${n}, bell out and gate in land on the island, alive`, false, `out=${JSON.stringify(out)} back=${JSON.stringify(w)} deaths=${deaths(s.since(mark))}`)
      }
      check('deaths in a row: five deaths, each respawned on the island exactly once', kept === 5, `${kept}/5`)
      check('deaths in a row: after each, the bell and the gate bring them back to the island with no further death', tripsOk === 5, `${tripsOk}/5`)
    } finally {
      writeFileSync(cfg, original)
      await s.run('mvinv reload', /[Rr]eload/).catch(() => {})
    }
    a.quit(); await sleep(1000)
  },

  /** K1029: a player who logged out while falling, and logs back in below the floor, is put on their island, not left to die. */
  async loginBelowFloor() {
    let a = await bot('Ash')
    await home(a)
    await platform(true)
    await sleep(1000)
    const mark = s.mark()
    await s.run('execute in minecraft:oneblock run tp Ash 0.5 -150 0.5', /Teleported/)
    a.quit()
    await s.waitFor(/Ash left the game/, 10000, mark)
    await sleep(1500)
    a = await bot('Ash')
    const login = s.since(mark).match(/Ash\[[^\]]*\] logged in with entity id \d+ at \(\[minecraft:oneblock\](-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)/)
    check('login below the floor: the bot really logged in below the floor', login && +login[2] < -64, login?.[0] ?? 'no login line')
    await sleep(2500)
    const w = await where('Ash')
    check('login below the floor: put on their island', onIsland(w), JSON.stringify(w))
    await heard(a, /falling into the void when you left, so you're back on your island/, 3000).then(() => check('login below the floor: told in plain words', true)).catch(e => check('login below the floor: told in plain words', false, e.message))
    check('login below the floor: no death', !diedLine('Ash').test(s.since(mark)))
    a.quit(); await sleep(1000)
  },

  /**
   * The fail-closed branches: with no island to stand on, nobody is put above the void. Fern never walks through the
   * gate, so has no island; the console puts Fern in the OneBlock world, as an admin could.
   */
  async failClosed() {
    const f = await bot('Fern')
    await platform(true)
    await s.run('execute in minecraft:oneblock run tp Fern 4.5 101 4.5', /Teleported/)
    await sleep(1500)
    let m = f.chatLog.length
    await s.run('kill Fern', /Killed/)
    await sleep(4000)
    let w = await where('Fern')
    check('fail closed: a death with no island respawns at the Waycave landing', atLanding(w), JSON.stringify(w))
    await heard(f, /island isn't ready to stand on, so you're at the Waycave/, 3000, m).then(() => check('fail closed: and says so', true)).catch(e => check('fail closed: and says so', false, e.message))
    // Logged in below the floor with no island: the Waycave.
    let mark = s.mark()
    await s.run('execute in minecraft:oneblock run tp Fern 0.5 -150 0.5', /Teleported/)
    f.quit()
    await s.waitFor(/Fern left the game/, 10000, mark)
    await sleep(1500)
    const f2 = await bot('Fern')
    await sleep(2500)
    w = await where('Fern')
    check('fail closed: a login below the floor with no island goes to the Waycave', atLanding(w), JSON.stringify(w))
    await heard(f2, /falling into the void when you left, so you're at the Waycave/, 3000).then(() => check('fail closed: and says so in plain words', true)).catch(e => check('fail closed: and says so in plain words', false, e.message))
    check('fail closed: no death on that login', !diedLine('Fern').test(s.since(mark)))
    f2.quit(); await sleep(1000)
    // Ash's island with its one block missing: not respawned above the void, but at the Waycave.
    const a = await bot('Ash')
    await home(a)
    await platform(true)
    await s.run('execute in minecraft:oneblock run tp Ash 4.5 101 -3.5', /Teleported/)
    await sleep(1000)
    try {
      await s.run('execute in minecraft:oneblock run setblock 0 100 0 minecraft:air', /Changed|Could not/)
      m = a.chatLog.length
      await s.run('kill Ash', /Killed/)
      await sleep(4000)
      w = await where('Ash')
      check('fail closed: with the one block missing, the respawn goes to the Waycave, not above the void', atLanding(w), JSON.stringify(w))
      await heard(a, /island isn't ready to stand on/, 3000, m).then(() => check('fail closed: and says why', true)).catch(e => check('fail closed: and says why', false, e.message))
    } finally {
      await s.run('execute in minecraft:oneblock run setblock 0 100 0 minecraft:grass_block', /Changed|Could not/)
    }
    a.quit(); await sleep(1000)
  },
}

try {
  await setup()
  const botless = process.env.SERVER_ONLY === '1'
  for (const [name, fn] of Object.entries(tests)) {
    if (botless ? name !== 'serverOnly' : (only.length ? !only.includes(name) : name === 'serverOnly' && false)) continue
    console.log(`--- ${name}`)
    try { await fn() } catch (e) { check(name + ' (ran to the end)', false, e.message.slice(0, 600)) }
  }
} catch (e) {
  // A set-up that fails must count as a failure, not as "0 passed, 0 failed".
  check('set-up finished', false, e.message.slice(0, 600))
} finally {
  const errs = s ? s.errors() : []
  console.log('server errors:', errs.length ? '\n' + errs.slice(0, 15).join('\n') : 'none')
  if (s && process.env.ONEVOID_TEST_LOG) writeFileSync(process.env.ONEVOID_TEST_LOG, s.log) // the console, for debugging
  if (s) { await s.stop(); s.remove() }
  const failed = results.filter(r => !r.ok)
  console.log(`\n${version}: ${results.length - failed.length} passed, ${failed.length} failed`)
  process.exit(failed.length ? 1 : 0)
}

// The PNG stays within same-origin tabs. Never put artwork in URLs or storage.
const valid = token => /^[a-f0-9-]{36}$/i.test(token || '')
export function createTransfer(env) {
  let sheet = new URLSearchParams(env.location.search).get('sheet')
  if (!valid(sheet)) sheet = null
  let busy = false
  return {
    connected: () => Boolean(sheet),
    send(target, render, name, sourcePpi, newSheet = false) {
      if (busy) return Promise.reject(Error('A transfer is in progress.'))
      if (!env.BroadcastChannel || !env.crypto?.randomUUID) return Promise.reject(Error('Use a secure browser or export a PNG.'))
      busy = true
      const dtf = target === 'dtf'
      const open = dtf || newSheet || !sheet
      const id = env.crypto.randomUUID()
      let meeting, channel, timer
      return new Promise((resolve, reject) => {
        let finished = false, sent = false, ready = !open, blob
        function finish(error) {
          if (finished) return
          finished = true
          clearTimeout(timer)
          meeting?.close()
          channel?.close()
          busy = false
          if (error) reject(error)
          else resolve()
        }
        function deliver() {
          if (finished || !ready || !blob || sent || !busy) return
          sent = true
          if (dtf) meeting.postMessage({type:'vector-png',blob,name})
          else {
            channel = new env.BroadcastChannel('ssb-dtf-studio-' + sheet)
            channel.onmessage = ({data}) => {
              if (data?.type === 'received' && data.id === id)
                finish(data.ok ? null : Error('The sheet could not import the artwork.'))
            }
            channel.postMessage({type:'artwork',blob,id,fileName:name,dpi:300,sourcePpi})
          }
        }
        timer = setTimeout(() => finish(Error('No reply. Check the destination tab or export a PNG.')), 45000)
        if (open) {
          meeting = new env.BroadcastChannel('ssb-vector-' + id)
          meeting.onmessage = ({data}) => {
            if (finished) return
            if (dtf && sent && data?.type === 'imported') return finish(data.ok ? null : Error('DTF Studio could not open this PNG.'))
            if (ready) return
            if (dtf && data?.type === 'dtf-ready') ready = true
            else if (!dtf && data?.type === 'sheet-ready' && valid(data.sheet)) {
              sheet = data.sheet
              ready = true
            }
            deliver()
          }
          const path = dtf ? '/dtf-studio.html' + (sheet ? '?sheet=' + sheet : '') : '/'
          env.open(path + '#vector=' + id, '_blank', 'noopener')
        }
        Promise.resolve().then(render).then(output => {
          if (!output || output.type !== 'image/png') throw Error('PNG rendering failed.')
          if (dtf && output.size > 50*1024*1024) throw Error('Reduce print width to stay under 50 MB.')
          blob = output
          deliver()
        }).catch(finish)
      }).finally(() => {busy=false; meeting?.close(); channel?.close(); clearTimeout(timer)})
    }
  }
}

import { describe, it, beforeAll, afterAll } from 'vitest'
import { DebugClient } from '@vscode/debugadapter-testsupport'
import * as path from 'path'
import { spawn, ChildProcess } from 'child_process'

// Log ALL DAP messages to see if there are reverse requests
describe('Log All DAP Messages', () => {
  let serverProcess: ChildProcess
  let dc: DebugClient
  let serverPort: number

  const PROGRAM_PATH = path.resolve(process.cwd(), 'test/fixtures/test1.js')
  const CWD = path.resolve(process.cwd(), 'test/fixtures')

  beforeAll(async () => {
    const debugServerPath = path.join(process.cwd(), 'js-debug/src/vsDebugServer.js')

    serverProcess = spawn('node', [debugServerPath], {
      stdio: ['ignore', 'pipe', 'pipe']
    })

    serverPort = await new Promise<number>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Server timeout')), 30000)
      serverProcess.stdout!.on('data', (data) => {
        const port = parseInt(data.toString().trim(), 10)
        if (!isNaN(port)) {
          clearTimeout(timeout)
          resolve(port)
        }
      })
    })

    console.log(`Debug server started on port ${serverPort}`)

    dc = new DebugClient('node', '', 'pwa-node')

    // Hook into the protocol client to log ALL messages
    const originalDispatch = (dc as any).dispatch
    ;(dc as any).dispatch = function(body: string) {
      const msg = JSON.parse(body)
      console.log('\n=== RECEIVED MESSAGE ===')
      console.log('Type:', msg.type)
      if (msg.type === 'event') {
        console.log('Event:', msg.event)
      } else if (msg.type === 'response') {
        console.log('Response to:', msg.command)
      } else if (msg.type === 'request') {
        console.log('⚠️ REVERSE REQUEST:', msg.command)
        console.log('Arguments:', JSON.stringify(msg.arguments, null, 2))
      }
      console.log('Full message:', JSON.stringify(msg, null, 2))
      console.log('========================\n')

      return originalDispatch.call(this, body)
    }

    await dc.start(serverPort)
  }, 35000)

  afterAll(async () => {
    if (dc) {
      try {
        await dc.disconnectRequest()
      } catch (e) {}
      await dc.stop()
    }
    if (serverProcess) {
      serverProcess.kill()
    }
  })

  it('should log all messages during launch', async () => {
    const launchArgs = {
      type: 'pwa-node',
      request: 'launch',
      name: 'Launch file',
      program: PROGRAM_PATH,
      cwd: CWD,
      __workspaceFolder: process.cwd()
    }

    console.log('Starting launch sequence...')

    await Promise.all([
      dc.waitForEvent('initialized').then(() => {
        console.log('-> Sending configurationDone')
        return dc.configurationDoneRequest()
      }),
      dc.launch(launchArgs)
    ])

    console.log('Launch complete, waiting 2 seconds for any additional messages...')
    await new Promise(resolve => setTimeout(resolve, 2000))
  }, 15000)
})

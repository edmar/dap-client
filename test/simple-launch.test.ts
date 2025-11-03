import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { DebugClient } from '@vscode/debugadapter-testsupport'
import * as path from 'path'
import { spawn, ChildProcess } from 'child_process'

// Reproduce the nvim-dap test: "can be debugged with simple config"
// This test just launches and waits for output, no breakpoints
describe('Simple Launch Test', () => {
  let serverProcess: ChildProcess
  let dc: DebugClient
  let serverPort: number

  const PROGRAM_PATH = './test/fixtures/test1.js'
  const CWD = './test/fixtures'

  beforeAll(async () => {
    const debugServerPath = path.join(process.cwd(), 'js-debug/src/vsDebugServer.js')

    // Start debug server
    serverProcess = spawn('node', [debugServerPath], {
      stdio: ['ignore', 'pipe', 'pipe']
    })

    // Wait for server to print the port
    serverPort = await new Promise<number>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Debug server failed to start within 30 seconds'))
      }, 30000)

      serverProcess.stdout!.on('data', (data) => {
        const port = parseInt(data.toString().trim(), 10)
        if (!isNaN(port)) {
          clearTimeout(timeout)
          resolve(port)
        }
      })

      serverProcess.stderr!.on('data', (data) => {
        console.error('Server stderr:', data.toString())
      })

      serverProcess.on('error', (error) => {
        clearTimeout(timeout)
        reject(error)
      })
    })

    console.log(`Debug server started on port ${serverPort}`)

    // Initialize debug client
    dc = new DebugClient('node', '', 'pwa-node')
    await dc.start(serverPort)
  }, 35000)

  afterAll(async () => {
    if (dc) {
      try {
        await dc.disconnectRequest()
      } catch (e) {
        // Ignore disconnect errors
      }
      await dc.stop()
    }

    if (serverProcess) {
      serverProcess.kill()
    }
  })

  it('can be debugged with simple config', async () => {
    const outputLines: string[] = []
    const allEvents: string[] = []

    // Listen for ALL events to see what we're getting
    ;(dc as any)._socketListeners = (dc as any)._socketListeners || []
    const originalEmit = (dc as any).emit
    ;(dc as any).emit = function(event: string, ...args: any[]) {
      allEvents.push(event)
      console.log('EVENT:', event, args[0]?.body ? JSON.stringify(args[0].body) : '')
      return originalEmit.apply(this, [event, ...args])
    }

    // Listen for output events
    dc.on('output', (event) => {
      if (event.body.category === 'stdout') {
        outputLines.push(event.body.output)
        console.log('STDOUT:', event.body.output.trim())
      }
    })

    console.log('Starting initialization...')

    // Initialize
    await dc.initializeRequest()
    await dc.waitForEvent('initialized')

    console.log('Launching program with:', { program: PROGRAM_PATH, cwd: CWD })

    // Launch FIRST
    const launchResp = await dc.launchRequest({
      type: 'pwa-node',
      request: 'launch',
      name: 'Launch file',
      program: PROGRAM_PATH,
      cwd: CWD
    } as any)

    console.log('Launch response success:', launchResp.success)

    console.log('Sending configuration done...')

    // Configuration done AFTER launch
    await dc.configurationDoneRequest()

    // Wait for thread to be created
    console.log('Waiting for thread event...')
    try {
      await dc.waitForEvent('thread', 2000)
      console.log('Got thread event!')
    } catch (e) {
      console.log('No thread event received')
    }

    // Get threads
    console.log('Getting threads...')
    const threadsResp = await dc.threadsRequest()
    console.log('Threads:', JSON.stringify(threadsResp.body))

    if (threadsResp.body.threads.length > 0) {
      const threadId = threadsResp.body.threads[0].id
      console.log('Sending continue for thread:', threadId)
      await dc.continueRequest({ threadId })
    } else {
      console.log('WARNING: No threads found - program may have already finished or not started')
    }

    console.log('Waiting for exited event...')

    // Wait for program to finish - try 'exited' instead of 'terminated'
    try {
      await dc.waitForEvent('exited', 5000)
      console.log('Got exited event!')
    } catch (e) {
      console.log('Timeout waiting for exited')
      console.log('All events received:', allEvents)
      console.log('Output lines:', outputLines)

      // Try waiting a bit more for any late events
      await new Promise(resolve => setTimeout(resolve, 1000))
      console.log('After waiting, events:', allEvents)
      console.log('After waiting, output:', outputLines)

      throw e
    }

    // Verify we got the expected output (test1.ts prints 4, 2, 6)
    expect(outputLines.length).toBeGreaterThanOrEqual(3)
  }, 15000)
})

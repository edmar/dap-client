import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { DebugClient } from '@vscode/debugadapter-testsupport'
import * as path from 'path'
import { spawn, ChildProcess } from 'child_process'

// Based on the hitBreakpoint pattern from DebugClient source code
// The key is to use Promise.all to run things in PARALLEL
describe('Correct DAP Sequence', () => {
  let serverProcess: ChildProcess
  let dc: DebugClient
  let serverPort: number

  const PROGRAM_PATH = path.resolve(process.cwd(), 'test/fixtures/test1.js')
  const CWD = path.resolve(process.cwd(), 'test/fixtures')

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

  it('should hit breakpoint using correct pattern', async () => {
    const launchArgs = {
      type: 'pwa-node',
      request: 'launch',
      name: 'Launch file',
      program: PROGRAM_PATH,
      cwd: CWD,
      __workspaceFolder: process.cwd()
    }

    const location = {
      path: PROGRAM_PATH,
      line: 4 // const c = a + b
    }

    console.log('Starting parallel sequence...')

    // This is the pattern from DebugClient.hitBreakpoint
    // Three promises run in parallel:
    const results = await Promise.all([
      // 1. Wait for initialized, set breakpoints, config done
      dc.waitForEvent('initialized').then(event => {
        console.log('Got initialized event')
        return dc.setBreakpointsRequest({
          lines: [location.line],
          breakpoints: [{ line: location.line }],
          source: { path: location.path }
        })
      }).then(response => {
        console.log('Breakpoint response:', JSON.stringify(response.body.breakpoints[0]))
        const bp = response.body.breakpoints[0]
        console.log('Breakpoint verified:', bp.verified)

        // Call configurationDone
        return dc.configurationDoneRequest()
      }).then(() => {
        console.log('Configuration done sent')
      }),

      // 2. Launch (which does initialize + launch)
      dc.launch(launchArgs).then(response => {
        console.log('Launch completed')
        return response
      }),

      // 3. Wait for stopped event
      dc.waitForEvent('stopped').then(event => {
        console.log('Stopped event:', JSON.stringify(event.body))
        return event
      })
    ])

    console.log('All promises resolved!')

    // If we got here, we hit the breakpoint!
    const stoppedEvent = results[2]
    expect(stoppedEvent.body.reason).toBe('breakpoint')

    // Get threads and stack trace
    const threadsResponse = await dc.threadsRequest()
    expect(threadsResponse.body.threads.length).toBeGreaterThan(0)

    const threadId = threadsResponse.body.threads[0].id
    const stackResponse = await dc.stackTraceRequest({ threadId })

    console.log('Stack frame:', JSON.stringify(stackResponse.body.stackFrames[0]))

    expect(stackResponse.body.stackFrames[0].line).toBe(location.line)
  }, 15000)
})

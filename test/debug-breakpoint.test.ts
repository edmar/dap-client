import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { DebugClient } from '@vscode/debugadapter-testsupport'
import * as path from 'path'
import { spawn, ChildProcess } from 'child_process'

describe('Debug Breakpoint Investigation', () => {
  let serverProcess: ChildProcess
  let dc: DebugClient
  let serverPort: number

  // Use relative paths like nvim-dap does
  const PROGRAM_PATH = './test/fixtures/test1.ts'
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

  it('should investigate breakpoint response', async () => {
    console.log('=== Starting manual DAP sequence ===')
    console.log('Program path:', PROGRAM_PATH)
    console.log('CWD:', CWD)

    // Initialize
    console.log('\n1. Sending initialize request...')
    const initResponse = await dc.initializeRequest()
    console.log('Initialize response:', JSON.stringify(initResponse.body, null, 2))

    // Wait for initialized event
    console.log('\n2. Waiting for initialized event...')
    await dc.waitForEvent('initialized')
    console.log('Received initialized event')

    // Configuration done (do this BEFORE setting breakpoints)
    console.log('\n3. Sending configuration done...')
    await dc.configurationDoneRequest()
    console.log('Configuration done')

    // Launch with minimal config like nvim-dap
    console.log('\n4. Launching program...')
    const launchResponse = await dc.launchRequest({
      type: 'pwa-node',
      request: 'launch',
      name: 'Launch file',
      program: PROGRAM_PATH,
      cwd: CWD
    } as any)
    console.log('Launch response:', JSON.stringify(launchResponse, null, 2))

    // Set breakpoint AFTER launch
    console.log('\n5. Setting breakpoint at line 4...')
    const breakpointResponse = await dc.setBreakpointsRequest({
      source: { path: PROGRAM_PATH },
      breakpoints: [{ line: 4 }]
    })
    console.log('Breakpoint response:', JSON.stringify(breakpointResponse.body, null, 2))

    const bp = breakpointResponse.body.breakpoints[0]
    console.log('\nBreakpoint details:')
    console.log('  - verified:', bp.verified)
    console.log('  - line:', bp.line)
    console.log('  - message:', bp.message)
    console.log('  - source:', bp.source)

    // Wait for stopped event with timeout
    console.log('\n6. Waiting for stopped event...')
    try {
      const stoppedEvent = await dc.waitForEvent('stopped', 5000)
      console.log('Stopped event:', JSON.stringify(stoppedEvent.body, null, 2))

      // Get threads
      const threadsResponse = await dc.threadsRequest()
      console.log('Threads:', JSON.stringify(threadsResponse.body, null, 2))

      expect(threadsResponse.body.threads.length).toBeGreaterThan(0)
    } catch (error) {
      console.error('Failed to receive stopped event:', error)
      throw error
    }
  }, 30000)
})

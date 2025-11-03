import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { DebugClient } from '@vscode/debugadapter-testsupport'
import * as path from 'path'
import { spawn, ChildProcess } from 'child_process'

// Try to just run the program without any breakpoints
describe('Simple Run Test', () => {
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
      serverProcess.on('error', (error) => {
        clearTimeout(timeout)
        reject(error)
      })
    })

    console.log(`Debug server started on port ${serverPort}`)

    dc = new DebugClient('node', '', 'pwa-node')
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

  it('should run program to completion', async () => {
    const outputLines: string[] = []

    // Collect output
    dc.on('output', (event) => {
      console.log('OUTPUT EVENT:', event.body.category, event.body.output?.trim())
      if (event.body.category === 'stdout') {
        outputLines.push(event.body.output)
      }
    })

    // Collect all events
    dc.on('thread', (event) => console.log('THREAD EVENT:', event.body))
    dc.on('exited', (event) => console.log('EXITED EVENT:', event.body))
    dc.on('terminated', (event) => console.log('TERMINATED EVENT'))

    const launchArgs = {
      type: 'pwa-node',
      request: 'launch',
      name: 'Launch file',
      program: PROGRAM_PATH,
      cwd: CWD,
      __workspaceFolder: process.cwd(),
      // Try different console modes to capture output
      console: 'integratedTerminal',
      outputCapture: 'std'
    }

    console.log('Starting launch with args:', launchArgs)

    // Use the parallel pattern but without breakpoints
    await Promise.all([
      // Handle initialized event
      dc.waitForEvent('initialized').then(() => {
        console.log('Got initialized')
        return dc.configurationDoneRequest()
      }).then(() => {
        console.log('Config done sent')
      }),

      // Launch
      dc.launch(launchArgs).then(() => {
        console.log('Launch completed')
      })
    ])

    console.log('Launch sequence done, waiting for program to finish...')

    // Wait for program to complete
    try {
      await dc.waitForEvent('exited', 10000)
      console.log('Got exited event!')
    } catch (e) {
      console.log('Timeout waiting for exited')
      console.log('Output lines collected:', outputLines)
    }

    // Check we got output
    console.log('Final output lines:', outputLines)
    expect(outputLines.length).toBeGreaterThanOrEqual(3)
  }, 20000)
})

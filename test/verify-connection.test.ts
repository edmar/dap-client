import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { DebugClient } from '@vscode/debugadapter-testsupport'
import * as path from 'path'
import { spawn, ChildProcess } from 'child_process'

describe('DAP Client Connection', () => {
  let serverProcess: ChildProcess
  let dc: DebugClient

  beforeAll(async () => {
    const debugServerPath = path.join(process.cwd(), 'js-debug/src/vsDebugServer.js')

    // Start debug server
    serverProcess = spawn('node', [debugServerPath, '9229', '127.0.0.1'], {
      stdio: ['ignore', 'pipe', 'pipe']
    })

    // Wait for server to be ready
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Debug server failed to start within 30 seconds'))
      }, 30000)

      serverProcess.stdout!.on('data', (data) => {
        if (data.toString().includes('Listening')) {
          clearTimeout(timeout)
          resolve()
        }
      })

      serverProcess.stderr!.on('data', (data) => {
        console.error('Server error:', data.toString())
      })

      serverProcess.on('error', (error) => {
        clearTimeout(timeout)
        reject(error)
      })
    })

    // Initialize debug client
    dc = new DebugClient('node', '', 'pwa-node')
  }, 35000)

  afterAll(async () => {
    // Clean up debug client
    if (dc) {
      try {
        await dc.disconnectRequest()
      } catch (e) {
        // Ignore disconnect errors - server may close connection abruptly
      }
      await dc.stop()
    }

    // Clean up server process
    if (serverProcess) {
      serverProcess.kill()
    }
  })

  it('should start debug server and listen on port 9229', () => {
    expect(serverProcess).toBeDefined()
    expect(serverProcess.killed).toBe(false)
  })

  it('should connect with DebugClient', async () => {
    await dc.start(9229)
    expect(dc).toBeDefined()
  })

  it('should initialize and support configuration done request', async () => {
    const initResponse = await dc.initializeRequest()

    expect(initResponse).toBeDefined()
    expect(initResponse.body).toBeDefined()
    expect(initResponse.body?.supportsConfigurationDoneRequest).toBeDefined()
  })

  it('should receive initialized event', async () => {
    const event = await dc.waitForEvent('initialized', 3000)
    expect(event).toBeDefined()
  })
})

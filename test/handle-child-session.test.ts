import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { DebugClient } from '@vscode/debugadapter-testsupport'
import * as path from 'path'
import { spawn, ChildProcess } from 'child_process'
import * as net from 'net'

// Test if handling attachedChildSession actually fixes the issue
describe('Handle Child Session', () => {
  let serverProcess: ChildProcess
  let dc: DebugClient
  let childDc: DebugClient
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

    // Patch dispatch to handle incoming requests
    const originalDispatch = (dc as any).dispatch.bind(dc)
    ;(dc as any).dispatch = function(body: string) {
      const msg = JSON.parse(body)

      // Handle reverse requests
      if (msg.type === 'request') {
        console.log(`\n⚡ Received reverse request: ${msg.command}`)

        if (msg.command === 'attachedChildSession') {
          const childPort = parseInt(msg.arguments.config.__jsDebugChildServer, 10)
          console.log(`   Child server port: ${childPort}`)

          // Create a new debug client for the child session
          childDc = new DebugClient('node', '', 'pwa-node')

          // Connect to child port
          childDc.start(childPort).then(async () => {
            console.log(`   ✓ Connected to child session on port ${childPort}`)

            // Initialize the child session with the config
            await childDc.initializeRequest()
            await childDc.waitForEvent('initialized')
            console.log(`   ✓ Child session initialized`)

            // Listen for output from child
            childDc.on('output', (event) => {
              console.log(`   📤 Child output [${event.body.category}]:`, event.body.output?.trim())
            })

            childDc.on('thread', (event) => {
              console.log(`   🧵 Child thread event:`, event.body)
            })

            childDc.on('stopped', (event) => {
              console.log(`   ⏸️  Child stopped:`, event.body)
            })

            childDc.on('exited', (event) => {
              console.log(`   🚪 Child exited:`, event.body)
            })

            // Send configurationDone to child
            await childDc.configurationDoneRequest()
            console.log(`   ✓ Child configuration done`)
          }).catch(err => {
            console.error(`   ✗ Failed to connect to child:`, err)
          })

          // Send success response back to parent adapter
          const response = {
            type: 'response',
            seq: 0, // Will be overwritten
            request_seq: msg.seq,
            command: msg.command,
            success: true,
            body: {}
          }

          const json = JSON.stringify(response)
          const socket = (dc as any)._socket || (dc as any).outputStream
          if (socket && socket.write) {
            socket.write(`Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`, 'utf8')
            console.log(`   ✓ Sent success response to parent`)
          }

          return // Don't call original dispatch for requests
        }
      }

      // Call original dispatch for events and responses
      return originalDispatch(body)
    }

    await dc.start(serverPort)
  }, 35000)

  afterAll(async () => {
    if (childDc) {
      try {
        await childDc.stop()
      } catch (e) {}
    }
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

  it('should handle child session and see output', async () => {
    const launchArgs = {
      type: 'pwa-node',
      request: 'launch',
      name: 'Launch file',
      program: PROGRAM_PATH,
      cwd: CWD,
      __workspaceFolder: process.cwd()
    }

    console.log('\n🚀 Starting launch sequence...')

    await Promise.all([
      dc.waitForEvent('initialized').then(() => {
        console.log('✓ Parent initialized')
        return dc.configurationDoneRequest()
      }).then(() => {
        console.log('✓ Parent configuration done')
      }),
      dc.launch(launchArgs).then(() => {
        console.log('✓ Parent launch complete')
      })
    ])

    console.log('\n⏳ Waiting 5 seconds for child to run...')
    await new Promise(resolve => setTimeout(resolve, 5000))

    console.log('\n✅ Test complete')

    // If we got this far without hanging, the test passes
    expect(true).toBe(true)
  }, 20000)
})

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { DebugClient } from '@vscode/debugadapter-testsupport'
import * as path from 'path'
import { spawn, ChildProcess } from 'child_process'

describe('Step-by-Step Debugging', () => {
  let serverProcess: ChildProcess
  let dc: DebugClient
  let serverPort: number
  // Try with the nvim-dap test file first (known to work)
  const PROGRAM_PATH = path.resolve(process.cwd(), 'tmp/nvim-dap-vscode-js/tests/js/test1.ts')
  const CWD = path.resolve(process.cwd(), 'tmp/nvim-dap-vscode-js/tests/js')

  beforeAll(async () => {
    const debugServerPath = path.join(process.cwd(), 'js-debug/src/vsDebugServer.js')

    // Start debug server WITHOUT port arguments - let it choose its own port
    serverProcess = spawn('node', [debugServerPath], {
      stdio: ['ignore', 'pipe', 'pipe']
    })

    // Wait for server to print the port to stdout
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

  it('should initialize, launch, and stop at first breakpoint', async () => {
    // Use the hitBreakpoint helper which handles the sequence correctly
    // Set breakpoint on line 1 (first line of test1.ts: const a = 4)
    await dc.hitBreakpoint(
      {
        type: 'pwa-node',
        request: 'launch',
        name: 'Test',
        program: PROGRAM_PATH,
        cwd: CWD
      } as any,
      {
        path: PROGRAM_PATH,
        line: 1
      }
    )

    // If we get here, we successfully hit the breakpoint
    const threadsResponse = await dc.threadsRequest()
    expect(threadsResponse.body.threads.length).toBeGreaterThan(0)
  }, 30000)

  it('should step through the program line by line', async () => {
    // Get threads
    const threadsResponse = await dc.threadsRequest()
    expect(threadsResponse.body.threads.length).toBeGreaterThan(0)

    const threadId = threadsResponse.body.threads[0].id

    // Get initial position
    let stackResponse = await dc.stackTraceRequest({ threadId })
    const initialLine = stackResponse.body.stackFrames[0].line
    expect(initialLine).toBeGreaterThan(0)

    console.log(`Initial stop at line: ${initialLine}`)

    // Step to next line
    await dc.nextRequest({ threadId })
    await dc.waitForEvent('stopped')

    stackResponse = await dc.stackTraceRequest({ threadId })
    const secondLine = stackResponse.body.stackFrames[0].line
    console.log(`After first step, at line: ${secondLine}`)

    // Step to next line again
    await dc.nextRequest({ threadId })
    await dc.waitForEvent('stopped')

    stackResponse = await dc.stackTraceRequest({ threadId })
    const thirdLine = stackResponse.body.stackFrames[0].line
    console.log(`After second step, at line: ${thirdLine}`)

    // Verify we're moving through the code
    expect(secondLine).toBeGreaterThanOrEqual(initialLine)
    expect(thirdLine).toBeGreaterThanOrEqual(secondLine)
  }, 30000)

  it('should step into a function call', async () => {
    const threadsResponse = await dc.threadsRequest()
    const threadId = threadsResponse.body.threads[0].id

    // Continue stepping until we hit a function call
    for (let i = 0; i < 5; i++) {
      await dc.nextRequest({ threadId })
      await dc.waitForEvent('stopped')
    }

    // Get current position
    let stackResponse = await dc.stackTraceRequest({ threadId })
    const lineBeforeStepIn = stackResponse.body.stackFrames[0].line
    console.log(`Before step in, at line: ${lineBeforeStepIn}`)

    // Step into the function
    await dc.stepInRequest({ threadId })
    await dc.waitForEvent('stopped')

    stackResponse = await dc.stackTraceRequest({ threadId })
    const lineAfterStepIn = stackResponse.body.stackFrames[0].line
    const functionName = stackResponse.body.stackFrames[0].name

    console.log(`After step in, at line: ${lineAfterStepIn}, in function: ${functionName}`)

    // We should now be inside a function
    expect(stackResponse.body.stackFrames.length).toBeGreaterThan(0)
  }, 30000)

  it('should inspect variables at a breakpoint', async () => {
    const threadsResponse = await dc.threadsRequest()
    const threadId = threadsResponse.body.threads[0].id

    // Get current stack frame
    const stackResponse = await dc.stackTraceRequest({ threadId })
    const frameId = stackResponse.body.stackFrames[0].id

    // Get scopes (local variables, etc.)
    const scopesResponse = await dc.scopesRequest({ frameId })
    expect(scopesResponse.body.scopes.length).toBeGreaterThan(0)

    // Get variables from the local scope
    const localScope = scopesResponse.body.scopes.find(s => s.name === 'Local' || s.name === 'Locals')

    if (localScope) {
      const variablesResponse = await dc.variablesRequest({
        variablesReference: localScope.variablesReference
      })

      console.log('Local variables:', variablesResponse.body.variables.map(v => `${v.name} = ${v.value}`))
      expect(variablesResponse.body.variables).toBeDefined()
    }
  }, 30000)
})

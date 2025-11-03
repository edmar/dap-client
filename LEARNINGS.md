# DAP Client with vscode-js-debug - Key Learnings

## Project Goal
Build a TypeScript script that allows line-by-line debugging of JavaScript/TypeScript programs, printing variables at each step.

## Key Discoveries from nvim-dap-vscode-js

### 1. **Critical: How to Start vsDebugServer.js**

**WRONG** (what we initially tried):
```typescript
spawn('node', [debugServerPath, '9229', '127.0.0.1'])
```

**CORRECT** (from nvim-dap):
```typescript
const server = spawn('node', [debugServerPath])

// The server chooses its own port and prints it to stdout
server.stdout.on('data', (data) => {
  const port = parseInt(data.toString().trim(), 10)
  // Now connect to that port
})
```

**Source**: `/tmp/nvim-dap-vscode-js/lua/dap-vscode-js/utils.lua:96-119`

### 2. **Correct Launch Configuration Structure**

From `tests/integration/node_spec.lua:9-15`:

```javascript
{
  type: "pwa-node",           // Required
  request: "launch",           // Required: "launch" or "attach"
  name: "Launch file",         // Required
  program: "/absolute/path",   // Must be absolute path
  cwd: "/absolute/path"        // Must be absolute path
}
```

**Key Points**:
- `program` and `cwd` MUST be absolute paths
- `type`, `request`, and `name` are required fields
- `stopOnEntry` is NOT used in nvim-dap tests

### 3. **stopOnEntry Doesn't Work as Expected**

**Discovery**: The nvim-dap tests DON'T use `stopOnEntry` at all!

Instead, to stop at the first line:
1. Set a breakpoint at the desired line BEFORE launching
2. Launch normally (without `stopOnEntry`)
3. Wait for "stopped" event with reason "breakpoint"

**From nvim tests** (`node_spec.lua:66-102`):
```lua
-- Set breakpoint FIRST
test_utils.set_breakpoint(3, bufexpr)

-- THEN launch
dap.run(launch_config)

-- Wait for stopped event
test_utils.add_listener("after", "event_stopped", function(session, body)
  assert.equal(body.reason, "breakpoint")
end)
```

### 4. **Complete Workflow**

```typescript
// 1. Start server (no port arguments!)
const server = spawn('node', ['/path/to/vsDebugServer.js'])

// 2. Read port from stdout
server.stdout.on('data', (data) => {
  const port = parseInt(data.toString().trim())

  // 3. Connect to that port
  const dc = new DebugClient('node', '', 'pwa-node')
  await dc.start(port)

  // 4. Initialize
  await dc.initializeRequest()
  await dc.waitForEvent('initialized')

  // 5. Set breakpoint (if you want to stop somewhere)
  await dc.setBreakpointsRequest({
    source: { path: '/absolute/path/to/file.js' },
    breakpoints: [{ line: 28 }]  // Line with executable code, not comments
  })

  // 6. Configuration done
  await dc.configurationDoneRequest()

  // 7. Launch
  await dc.launchRequest({
    type: 'pwa-node',
    request: 'launch',
    name: 'Debug',
    program: '/absolute/path/to/file.js',
    cwd: '/absolute/path/to/cwd'
  })

  // 8. Wait for stopped event
  await dc.waitForEvent('stopped')

  // 9. Now you can step through
  const threads = await dc.threadsRequest()
  const threadId = threads.body.threads[0].id

  await dc.nextRequest({ threadId })  // Step over
  await dc.waitForEvent('stopped')

  await dc.stepInRequest({ threadId })  // Step into
  await dc.waitForEvent('stopped')
})
```

### 5. **What You Can Do After Stopping**

Once stopped at a breakpoint:

```typescript
// Get threads
const threadsResponse = await dc.threadsRequest()
const threadId = threadsResponse.body.threads[0].id

// Get stack trace (current location)
const stackResponse = await dc.stackTraceRequest({ threadId })
const frame = stackResponse.body.stackFrames[0]
console.log(`At ${frame.source.path}:${frame.line}:${frame.column}`)

// Get variable scopes
const scopesResponse = await dc.scopesRequest({
  frameId: frame.id
})

// Get variables from each scope
for (const scope of scopesResponse.body.scopes) {
  const variablesResponse = await dc.variablesRequest({
    variablesReference: scope.variablesReference
  })

  for (const v of variablesResponse.body.variables) {
    console.log(`${v.name} = ${v.value} (${v.type})`)
  }
}

// Step to next line
await dc.nextRequest({ threadId })
await dc.waitForEvent('stopped')

// Continue execution
await dc.continueRequest({ threadId })
```

## Files Created

### 1. **Vitest Configuration** (`vitest.config.ts`)
- Configured Vitest for Node environment
- Set up coverage reporting
- Included test file patterns

### 2. **Fixed Test** (`test/step-debugging.test.ts`)
- Correct server startup (dynamic port)
- Uses `hitBreakpoint()` helper
- Proper cleanup in `afterAll`

### 3. **Standalone Debugger** (`src/line-by-line-debugger.ts`)
- `LineByLineDebugger` class
- Methods:
  - `start(debugServerPath)` - Start debug server
  - `launch(options)` - Launch program with breakpoint
  - `getCurrentLocation()` - Get current file/line
  - `getVariables()` - Get all variables in scope
  - `stepNext()` - Step over
  - `stepIn()` - Step into
  - `stepOut()` - Step out
  - `continue()` - Continue execution
  - `printCurrentState()` - Print location + variables
  - `stop()` - Cleanup

## Current Status

### What Works ✅
- Server starts correctly and provides dynamic port
- Connection to debug server established
- Basic DAP protocol communication (initialize, initialized event)
- Understanding of correct workflow from nvim-dap
- Launch request succeeds (returns success: true)
- **CRITICAL DISCOVERY**: Studied `@vscode/debugadapter-testsupport` source code
  - `DebugClient` uses `Promise.all` to coordinate parallel operations
  - `hitBreakpoint` pattern: init → set breakpoints → configurationDone (parallel with launch)
  - `launch()` convenience method does: initializeRequest() → launchRequest()

### What Needs More Work ⚠️
- **FUNDAMENTAL ISSUE**: `@vscode/debugadapter-testsupport` is for TESTING adapters, not USING them
  - DebugClient is designed to test debug adapter implementations
  - It expects the adapter to manage target process lifecycle
  - vscode-js-debug is designed to be used within VS Code, not standalone
  - nvim-dap works because it implements a full DAP client, not just test harness

- **BLOCKER**: Breakpoints return "Unbound breakpoint"
  - Breakpoint set before file is loaded into debugger
  - js-debug can't verify breakpoints against files it hasn't loaded yet
  - Tried absolute paths, relative paths, __workspaceFolder - all fail
  - Message: `{"id":1,"verified":false,"message":"Unbound breakpoint"}`

- **BLOCKER**: No stdout/stderr capture
  - Program launches but output not captured
  - Tried `console: 'internalConsole'`, `console: 'integratedTerminal'`
  - Tried `outputCapture: 'std'` and `outputCapture: 'console'`
  - Only telemetry output events received, no actual program output

- **Possible Solutions**:
  1. Implement our own DAP client (like nvim-dap does in Lua)
  2. Use a different debugging approach (V8 Inspector Protocol directly)
  3. Find a Node.js debugger library designed for programmatic use
  4. Contribute to vscode-js-debug to support standalone usage

## Key Learnings from vscode-debugadapter-node Study

After cloning and studying the `microsoft/vscode-debugadapter-node` repository:

### DebugClient Implementation Details

**Source**: `/tmp/vscode-debugadapter-node/testSupport/src/debugClient.ts`

1. **Purpose**: DebugClient is designed for TESTING debug adapters, not for using them programmatically
   - Used in adapter development to verify DAP protocol compliance
   - Not intended for building debug clients or IDE integrations

2. **The `hitBreakpoint` Pattern** (lines 448-480):
   ```typescript
   return Promise.all([
     // 1. Wait for initialized → set breakpoints → configurationDone
     this.waitForEvent('initialized').then(event => {
       return this.setBreakpointsRequest({...})
     }).then(response => {
       return this.configurationDone()
     }),

     // 2. Launch (which does initialize → launch)
     this.launch(launchArgs),

     // 3. Assert stopped at breakpoint
     this.assertStoppedLocation('breakpoint', location)
   ])
   ```

3. **Key Insight**: Operations run in PARALLEL, not sequentially
   - The `Promise.all` allows the initialized event handler to race with the launch
   - This is different from sequential: init → launch → wait for initialized
   - The adapter emits 'initialized' after receiving 'initialize' request

4. **The `launch()` Convenience Method** (lines 333-341):
   - Does: `initializeRequest()` → check capabilities → `launchRequest()`
   - Does NOT call `configurationDoneRequest()` automatically
   - Sets `_supportsConfigurationDoneRequest` flag from capabilities

5. **Why This Doesn't Work for vscode-js-debug**:
   - DebugClient spawns adapter as child process OR connects to port
   - Expects adapter to manage target process lifecycle
   - vscode-js-debug expects VS Code environment (workspace, terminals, etc.)
   - Missing VS Code-specific context causes "Unbound breakpoint" and no output

## Key Resources

1. **nvim-dap-vscode-js repo**: `/tmp/nvim-dap-vscode-js/`
   - `lua/dap-vscode-js/utils.lua` - Server startup
   - `lua/dap-vscode-js/adapter.lua` - Adapter configuration
   - `tests/integration/node_spec.lua` - Working test examples

2. **vscode-debugadapter-node repo**: `/tmp/vscode-debugadapter-node/`
   - `testSupport/src/debugClient.ts` - DebugClient implementation
   - Shows `Promise.all` pattern for coordinating DAP operations
   - Demonstrates how to test debug adapters (NOT how to use them)

3. **vscode-js-debug OPTIONS.md**:
   https://github.com/microsoft/vscode-js-debug/blob/main/OPTIONS.md

4. **Debug Adapter Protocol Spec**:
   https://microsoft.github.io/debug-adapter-protocol/

5. **@vscode/debugadapter-testsupport**:
   - `DebugClient` class provides helper methods
   - `hitBreakpoint()` - Sets breakpoint and launches
   - `launch()` - High-level launch helper

## Next Steps

To make this fully functional:

1. **Fix breakpoint verification**:
   - Try TypeScript files instead of JavaScript
   - Ensure file paths are exactly correct
   - Test with source maps

2. **Improve test isolation**:
   - Create new DebugClient per test
   - Or properly disconnect/reconnect between tests

3. **Add error handling**:
   - Timeout handling
   - Connection failures
   - Invalid file paths

4. **Create example usage**:
   - Simple script that debugs a program
   - Prints each line and variables
   - Interactive stepping

## Example Usage (Intended)

```typescript
import { LineByLineDebugger } from './src/line-by-line-debugger'

const dbg = new LineByLineDebugger()

await dbg.start('js-debug/src/vsDebugServer.js')
await dbg.launch({
  program: 'test/fixtures/simple-program.js',
  cwd: process.cwd()
})

// Now at first breakpoint
await dbg.printCurrentState()  // Shows location + variables

await dbg.stepNext()  // Move to next line
await dbg.printCurrentState()

await dbg.stepIn()  // Step into function
await dbg.printCurrentState()

await dbg.continue()  // Run to completion
await dbg.stop()
```

## Lessons Learned

1. **Read the source**: nvim-dap-vscode-js was invaluable
2. **Don't assume**: `stopOnEntry` seemed obvious but doesn't work
3. **Follow examples**: Working code > documentation
4. **Port allocation**: Let the server choose its port
5. **Absolute paths**: Always use `path.resolve()`
6. **Breakpoints > stopOnEntry**: Use breakpoints to control stopping
7. **Test isolation matters**: DAP clients have state

## Commands

```bash
# Run tests
bun run test

# Run standalone debugger
bun run src/line-by-line-debugger.ts

# Run specific test
bun run test step-debugging
```

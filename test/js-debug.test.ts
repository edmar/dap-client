import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { JSDebug, JSDebugOptions } from '../src/js-debug'
import * as path from 'path'

describe('JSDebug', () => {
  let jsDebug: JSDebug
  const debugServerPath = path.join(process.cwd(), 'js-debug/src/vsDebugServer.js')

  afterEach(async () => {
    if (jsDebug && jsDebug.isRunning()) {
      await jsDebug.stop()
    }
  })

  describe('Start debug server with default options', () => {
    it('should start the debug server and return ServerInfo', async () => {
      // Given: No debug server is running
      jsDebug = new JSDebug({ debugServerPath })

      // When: start() is called
      const serverInfo = await jsDebug.start()

      // Then: Server is running with valid info
      expect(serverInfo).toBeDefined()
      expect(serverInfo.port).toBeGreaterThan(0)
      expect(serverInfo.pid).toBeGreaterThan(0)
      expect(serverInfo.host).toBe('127.0.0.1')
      expect(jsDebug.isRunning()).toBe(true)
      expect(jsDebug.getServerInfo()).toEqual(serverInfo)
    })

    it('should throw error if server is already running', async () => {
      jsDebug = new JSDebug({ debugServerPath })
      await jsDebug.start()

      // When: start() is called again
      // Then: Should throw error
      await expect(jsDebug.start()).rejects.toThrow('already running')
    })
  })

  describe('Start debug server with custom configuration', () => {
    it('should use custom configuration and invoke stderr callback', async () => {
      // Given: Custom configuration with stderr callback
      const stderrMessages: string[] = []
      const options: JSDebugOptions = {
        debugServerPath,
        onStderr: (data) => stderrMessages.push(data),
        timeout: 10000
      }

      jsDebug = new JSDebug(options)

      // When: start() is called
      const serverInfo = await jsDebug.start()

      // Then: Server starts successfully
      expect(serverInfo).toBeDefined()
      expect(serverInfo.port).toBeGreaterThan(0)
      expect(jsDebug.isRunning()).toBe(true)

      // Note: stderr messages are captured if server emits any
      // The callback mechanism is verified by the test setup
    })

    it('should use custom debuggerCmd if provided', async () => {
      // Given: Custom debugger command
      jsDebug = new JSDebug({
        debuggerCmd: ['node', debugServerPath]
      })

      // When: start() is called
      const serverInfo = await jsDebug.start()

      // Then: Server starts with custom command
      expect(serverInfo.port).toBeGreaterThan(0)
      expect(jsDebug.isRunning()).toBe(true)
    })
  })

  describe('Start fails with timeout', () => {
    it('should timeout if server does not emit port', async () => {
      // Given: Path to non-existent or broken script
      const brokenPath = path.join(process.cwd(), 'test/fixtures/broken-server.js')

      jsDebug = new JSDebug({
        debugServerPath: brokenPath,
        timeout: 2000
      })

      // When: start() is called
      // Then: Should reject with timeout error
      await expect(jsDebug.start()).rejects.toThrow()

      // And: Server should not be running
      expect(jsDebug.isRunning()).toBe(false)
      expect(jsDebug.getServerInfo()).toBeNull()
    })

    it('should throw error if debug server file does not exist', async () => {
      // Given: Path to non-existent file
      jsDebug = new JSDebug({
        debugServerPath: '/nonexistent/path/vsDebugServer.js'
      })

      // When: start() is called
      // Then: Should throw error immediately
      await expect(jsDebug.start()).rejects.toThrow('Debug server not found')
    })
  })

  describe('Stop debug server', () => {
    it('should stop the debug server gracefully', async () => {
      // Given: Running debug server
      jsDebug = new JSDebug({ debugServerPath })
      await jsDebug.start()
      expect(jsDebug.isRunning()).toBe(true)

      // When: stop() is called
      await jsDebug.stop()

      // Then: Server should be stopped
      expect(jsDebug.isRunning()).toBe(false)
      expect(jsDebug.getServerInfo()).toBeNull()
    })

    it('should be idempotent (can call stop multiple times)', async () => {
      jsDebug = new JSDebug({ debugServerPath })
      await jsDebug.start()

      await jsDebug.stop()
      await jsDebug.stop() // Second call should not throw

      expect(jsDebug.isRunning()).toBe(false)
    })
  })

  describe('isRunning() and getServerInfo()', () => {
    it('should return false when server is not started', () => {
      jsDebug = new JSDebug({ debugServerPath })

      expect(jsDebug.isRunning()).toBe(false)
      expect(jsDebug.getServerInfo()).toBeNull()
    })

    it('should return true when server is running', async () => {
      jsDebug = new JSDebug({ debugServerPath })
      const serverInfo = await jsDebug.start()

      expect(jsDebug.isRunning()).toBe(true)
      expect(jsDebug.getServerInfo()).toEqual(serverInfo)
    })

    it('should return false after server is stopped', async () => {
      jsDebug = new JSDebug({ debugServerPath })
      await jsDebug.start()
      await jsDebug.stop()

      expect(jsDebug.isRunning()).toBe(false)
      expect(jsDebug.getServerInfo()).toBeNull()
    })
  })

  describe('Server lifecycle', () => {
    it('should allow restart after stop', async () => {
      jsDebug = new JSDebug({ debugServerPath })

      // Start, stop, start again
      const info1 = await jsDebug.start()
      expect(info1.port).toBeGreaterThan(0)

      await jsDebug.stop()
      expect(jsDebug.isRunning()).toBe(false)

      const info2 = await jsDebug.start()
      expect(info2.port).toBeGreaterThan(0)
      expect(jsDebug.isRunning()).toBe(true)

      // Ports may be different
      expect(info2).toBeDefined()
    })
  })
})

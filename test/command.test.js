const test = require('node:test')
const assert = require('node:assert/strict')
const { failureMessage } = require('../command')

test('returns the error message when error is set', () => {
    const result = { error: new Error('spawnSync nuget ENOENT'), status: null, stdout: null, stderr: null }
    assert.equal(failureMessage(result), 'spawnSync nuget ENOENT')
})

test('returns trimmed stderr when status is not 0', () => {
    const result = { status: 1, stdout: 'some output\n', stderr: '  build failed\n' }
    assert.equal(failureMessage(result), 'build failed')
})

test('returns trimmed stdout when status is not 0 and stderr is empty', () => {
    const result = { status: 1, stdout: '  error MSB1009\n', stderr: '' }
    assert.equal(failureMessage(result), 'error MSB1009')
})

test('returns the exit code when status is not 0 and there is no output', () => {
    const result = { status: 3, stdout: ' \n', stderr: '' }
    assert.equal(failureMessage(result), 'exit code 3')
})

test('returns the signal name when a signal stopped the process', () => {
    const result = { status: null, signal: 'SIGTERM', stdout: '', stderr: '' }
    assert.equal(failureMessage(result), 'signal SIGTERM')
})

test('returns null when status is 0 and stderr is empty', () => {
    const result = { status: 0, stdout: 'done\n', stderr: '' }
    assert.equal(failureMessage(result), null)
})

test('returns null when status is 0 and stderr has text', () => {
    const result = { status: 0, stdout: '', stderr: 'warning: deprecated option\n' }
    assert.equal(failureMessage(result), null)
})

test('accepts null or undefined stdout and stderr', () => {
    assert.equal(failureMessage({ status: 2, stdout: null, stderr: null }), 'exit code 2')
    assert.equal(failureMessage({ status: 2 }), 'exit code 2')
    assert.equal(failureMessage({ status: 0, stdout: null, stderr: undefined }), null)
})

const test = require('node:test')
const assert = require('node:assert/strict')
const { AUDIENCE, TOKEN_URL, selectAuth, requestNugetApiKey } = require('../oidc')

const DEFAULT_FEED = 'https://api.nuget.org/v3/index.json'
const REQUEST_URL = 'https://token.example/req?api-version=2.0'
const REQUEST_TOKEN = 'request-token-secret'
const OIDC_TOKEN = 'oidc-jwt-secret'
const API_KEY = 'api-key-secret'
const USER = 'someone'

const oidcEnv = {
    ACTIONS_ID_TOKEN_REQUEST_URL: REQUEST_URL,
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: REQUEST_TOKEN
}

function oidcInput(fields){
    return { nugetKey: '', nugetUser: USER, nugetFeed: DEFAULT_FEED, env: oidcEnv, ...fields }
}

// Returns a fake fetch that gives the replies in sequence and records each call
function fakeFetch(...replies){
    const calls = []
    const fetchImpl = async (url, options) => {
        calls.push({ url, options })
        const reply = replies[calls.length - 1]
        if(reply instanceof Error){
            throw reply
        }
        return reply()
    }
    return { fetchImpl, calls }
}

function json(body, status = 200){
    return () => new Response(JSON.stringify(body), { status })
}

function text(body, status){
    return () => new Response(body, { status })
}

function assertNoSecret(error){
    for(const secret of [REQUEST_TOKEN, OIDC_TOKEN, API_KEY]){
        assert.ok(!error.message.includes(secret), `message contains ${secret}`)
    }
}

function request(fetchImpl, mask){
    return requestNugetApiKey({ user: USER, env: oidcEnv, fetchImpl, mask })
}

test('selectAuth returns key when key is set and user is empty', () => {
    assert.equal(selectAuth({ nugetKey: 'k', nugetUser: '', nugetFeed: DEFAULT_FEED, env: oidcEnv }), 'key')
})

test('selectAuth returns key when key and user are set, with no check', () => {
    const input = { nugetKey: 'k', nugetUser: USER, nugetFeed: 'https://nuget.pkg.github.com/owner/index.json', env: {} }
    assert.equal(selectAuth(input), 'key')
})

test('selectAuth returns key when key and user are empty', () => {
    assert.equal(selectAuth({ nugetKey: '', nugetUser: '', nugetFeed: DEFAULT_FEED, env: {} }), 'key')
})

test('selectAuth returns oidc for user with the default feed', () => {
    assert.equal(selectAuth(oidcInput()), 'oidc')
})

test('selectAuth returns oidc for user with the www.nuget.org feed', () => {
    assert.equal(selectAuth(oidcInput({ nugetFeed: 'https://www.nuget.org/api/v2/package' })), 'oidc')
})

test('selectAuth compares the host name without case', () => {
    assert.equal(selectAuth(oidcInput({ nugetFeed: 'https://API.NuGet.ORG/v3/index.json' })), 'oidc')
})

test('selectAuth throws when the request URL variable is missing', () => {
    const env = { ACTIONS_ID_TOKEN_REQUEST_TOKEN: REQUEST_TOKEN }
    assert.throws(() => selectAuth(oidcInput({ env })), /id-token: write/)
})

test('selectAuth throws when the request token variable is missing', () => {
    const env = { ACTIONS_ID_TOKEN_REQUEST_URL: REQUEST_URL }
    assert.throws(() => selectAuth(oidcInput({ env })), /id-token: write/)
})

test('selectAuth throws for a custom feed host', () => {
    const nugetFeed = 'https://nuget.pkg.github.com/owner/index.json'
    assert.throws(() => selectAuth(oidcInput({ nugetFeed })), /nuget-user.*nuget\.org feed.*nuget-key/s)
})

test('selectAuth throws for a host that only ends with the nuget.org text', () => {
    for(const nugetFeed of ['https://api.nuget.org.example.com/v3/index.json', 'https://evilnuget.org/']){
        assert.throws(() => selectAuth(oidcInput({ nugetFeed })), /nuget-key/, nugetFeed)
    }
})

test('selectAuth throws for an http nuget.org feed', () => {
    assert.throws(() => selectAuth(oidcInput({ nugetFeed: 'http://api.nuget.org/v3/index.json' })), /nuget-key/)
})

test('selectAuth throws for a feed that is not a URL', () => {
    assert.throws(() => selectAuth(oidcInput({ nugetFeed: 'not a url' })), /nuget-key/)
})

test('requestNugetApiKey returns the API key and makes the two calls', async () => {
    const { fetchImpl, calls } = fakeFetch(json({ value: OIDC_TOKEN }), json({ apiKey: API_KEY }))

    assert.equal(await request(fetchImpl), API_KEY)
    assert.equal(calls.length, 2)

    const first = new URL(calls[0].url)
    assert.equal(first.origin + first.pathname, 'https://token.example/req')
    assert.equal(first.searchParams.get('api-version'), '2.0')
    assert.equal(first.searchParams.get('audience'), AUDIENCE)
    assert.equal(calls[0].options.headers.Authorization, `Bearer ${REQUEST_TOKEN}`)
    assert.ok(calls[0].options.signal instanceof AbortSignal)

    const second = calls[1]
    assert.equal(String(second.url), TOKEN_URL)
    assert.equal(second.options.method, 'POST')
    assert.deepEqual(second.options.headers, {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${OIDC_TOKEN}`,
        'User-Agent': 'PublishVLNuget'
    })
    assert.deepEqual(JSON.parse(second.options.body), { username: USER, tokenType: 'ApiKey' })
    assert.ok(second.options.signal instanceof AbortSignal)
})

test('requestNugetApiKey masks the OIDC token and the API key', async () => {
    const { fetchImpl } = fakeFetch(json({ value: OIDC_TOKEN }), json({ apiKey: API_KEY }))
    const masked = []

    await request(fetchImpl, (value) => masked.push(value))
    assert.deepEqual(masked, [OIDC_TOKEN, API_KEY])
})

test('requestNugetApiKey rejects when the first call has status 500', async () => {
    const { fetchImpl, calls } = fakeFetch(text('server error', 500))

    await assert.rejects(request(fetchImpl), (error) => {
        assert.match(error.message, /OIDC token/)
        assert.match(error.message, /500/)
        assertNoSecret(error)
        return true
    })
    assert.equal(calls.length, 1)
})

test('requestNugetApiKey rejects when the first reply has no value', async () => {
    const { fetchImpl } = fakeFetch(json({ count: 1 }))

    await assert.rejects(request(fetchImpl), (error) => {
        assert.match(error.message, /OIDC token/)
        assertNoSecret(error)
        return true
    })
})

test('requestNugetApiKey rejects when the second call has status 401 with a JSON error', async () => {
    const { fetchImpl } = fakeFetch(json({ value: OIDC_TOKEN }), json({ error: 'No matching policy' }, 401))

    await assert.rejects(request(fetchImpl), (error) => {
        assert.match(error.message, /API key/)
        assert.match(error.message, /401/)
        assert.match(error.message, /No matching policy/)
        assert.match(error.message, /nuget-user/)
        assertNoSecret(error)
        return true
    })
})

test('requestNugetApiKey rejects when the second call has status 500 with a text body', async () => {
    const { fetchImpl } = fakeFetch(json({ value: OIDC_TOKEN }), text('  Service unavailable\n', 500))

    await assert.rejects(request(fetchImpl), (error) => {
        assert.match(error.message, /500/)
        assert.match(error.message, /Service unavailable/)
        assertNoSecret(error)
        return true
    })
})

test('requestNugetApiKey rejects when the second reply has no apiKey', async () => {
    const { fetchImpl } = fakeFetch(json({ value: OIDC_TOKEN }), json({ other: 'x' }))

    await assert.rejects(request(fetchImpl), (error) => {
        assert.match(error.message, /API key/)
        assertNoSecret(error)
        return true
    })
})

test('requestNugetApiKey rejects with the cause message on a network error', async () => {
    const { fetchImpl } = fakeFetch(json({ value: OIDC_TOKEN }), new TypeError('fetch failed: ECONNRESET'))

    await assert.rejects(request(fetchImpl), (error) => {
        assert.match(error.message, /API key/)
        assert.match(error.message, /fetch failed: ECONNRESET/)
        assertNoSecret(error)
        return true
    })
})

test('requestNugetApiKey removes secrets from the server detail', async () => {
    const { fetchImpl } = fakeFetch(json({ value: OIDC_TOKEN }), text(`bad token ${OIDC_TOKEN}`, 400))

    await assert.rejects(request(fetchImpl), (error) => {
        assert.match(error.message, /bad token/)
        assertNoSecret(error)
        return true
    })
})

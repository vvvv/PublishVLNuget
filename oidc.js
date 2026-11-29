const AUDIENCE = 'https://www.nuget.org'
const TOKEN_URL = 'https://www.nuget.org/api/v2/token'
const TIMEOUT_MS = 30000
const NUGET_HOSTS = ['api.nuget.org', 'www.nuget.org', 'nuget.org']

function hasText(value){
    return typeof value === 'string' && value.trim() !== ''
}

function isNugetOrgFeed(feed){
    let url
    try{
        url = new URL(feed)
    }
    catch{
        return false
    }
    return url.protocol === 'https:' && NUGET_HOSTS.includes(url.hostname.toLowerCase())
}

// Returns 'key' or 'oidc', or throws when the OIDC mode cannot work
function selectAuth({ nugetKey, nugetUser, nugetFeed, env }){
    if(hasText(nugetKey) || !hasText(nugetUser)){
        return 'key'
    }

    if(!hasText(env.ACTIONS_ID_TOKEN_REQUEST_URL) || !hasText(env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)){
        throw new Error('nuget-user is set, but GitHub gives no OIDC token to this job. ' +
            'Add "permissions:" with "id-token: write" to the job.')
    }

    if(!isNugetOrgFeed(nugetFeed)){
        throw new Error('nuget-user (Trusted Publishing) works only with the nuget.org feed. ' +
            'For a different feed, use nuget-key.')
    }

    return 'oidc'
}

// Removes the known secret values from a text
function redact(text, secrets){
    let result = text
    for(const secret of secrets){
        if(hasText(secret)){
            result = result.split(secret).join('***')
        }
    }
    return result
}

// Makes the call and reads the body as text. Throws when the call or the read fails.
async function send(fetchImpl, name, url, options, secrets){
    try{
        const response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) })
        const text = await response.text()
        return { status: response.status, text }
    }
    catch(error){
        const message = (error && error.message) || String(error)
        throw new Error(`${name} failed: ${redact(message, secrets)}`, { cause: error })
    }
}

function parseJson(text){
    try{
        return JSON.parse(text)
    }
    catch{
        return undefined
    }
}

// Gets a GitHub OIDC token and exchanges it for a short-lived nuget.org API key
async function requestNugetApiKey({ user, env, fetchImpl = fetch, mask = () => {} }){
    const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN
    const oidcName = 'The request for the GitHub OIDC token'
    const tokenName = 'The request for the nuget.org API key'

    const oidcUrl = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL)
    oidcUrl.searchParams.set('audience', AUDIENCE)

    const oidc = await send(fetchImpl, oidcName, oidcUrl.href, {
        headers: { Authorization: `Bearer ${requestToken}` }
    }, [requestToken])

    if(oidc.status !== 200){
        throw new Error(`${oidcName} failed with HTTP status ${oidc.status}.`)
    }

    const oidcBody = parseJson(oidc.text)
    const oidcToken = oidcBody && oidcBody.value
    if(!hasText(oidcToken)){
        throw new Error(`${oidcName} failed: the reply has no token.`)
    }
    mask(oidcToken)

    const secrets = [requestToken, oidcToken]
    const reply = await send(fetchImpl, tokenName, TOKEN_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${oidcToken}`,
            'User-Agent': 'PublishVLNuget'
        },
        body: JSON.stringify({ username: user, tokenType: 'ApiKey' })
    }, secrets)

    const body = parseJson(reply.text)

    if(reply.status !== 200){
        const detail = body && typeof body.error === 'string' ? body.error : reply.text.trim()
        throw new Error(`${tokenName} failed with HTTP status ${reply.status}: ${redact(detail, secrets)}. ` +
            'Make sure that nuget-user is the nuget.org profile name of the person who made the Trusted Publishing policy.')
    }

    const apiKey = body && body.apiKey
    if(!hasText(apiKey)){
        throw new Error(`${tokenName} failed: the reply has no API key.`)
    }
    mask(apiKey)

    return apiKey
}

module.exports = { AUDIENCE, TOKEN_URL, selectAuth, requestNugetApiKey }

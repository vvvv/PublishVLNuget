// Returns null when a spawnSync result passed, else a message that tells why it failed
function failureMessage(result){
    if(result.error){
        return result.error.message || String(result.error)
    }

    if(result.status === 0){
        return null
    }

    const stderr = (result.stderr || '').trim()
    if(stderr){
        return stderr
    }

    const stdout = (result.stdout || '').trim()
    if(stdout){
        return stdout
    }

    // A signal stopped the process when status is null
    if(result.status === null && result.signal){
        return `signal ${result.signal}`
    }

    return `exit code ${result.status}`
}

module.exports = { failureMessage }

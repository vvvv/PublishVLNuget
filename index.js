const core = require('@actions/core');
const spawnSync = require('child_process').spawnSync
const existsSync = require("fs").existsSync
const path = require('path')
const { failureMessage } = require('./command')
const { selectAuth, requestNugetApiKey } = require('./oidc')

class Action{
    constructor(){
        this.nuspec = core.getInput('nuspec')
        this.csproj = core.getInput('csproj')
        // Check if csproj is assigned. If it is, create an array with invidual entries or return an empty array
        this.csprojs = this.csproj ? this.csproj.split(/[,\n]+/).map(p => p.trim()).filter(Boolean) : []
        this.icon_src = core.getInput('icon-src')
        this.icon_dst = core.getInput('icon-dst')
        this.nuget_key = core.getInput('nuget-key')
        this.nuget_user = core.getInput('nuget-user')
        this.nuget_feed = core.getInput('nuget-feed')
        this.use_symbols = core.getInput('use-symbols')
        this.version = core.getInput('version')
    }

    // Executes a blocking command
    executeCommand(command){
        console.log(`==> Executing ${command}`)

        const INPUT = command.split(" ")
        const TOOL = INPUT[0], ARGS = INPUT.slice(1)
        
        return spawnSync(TOOL, ARGS, { encoding: 'utf-8' })
    }

    
    // Prints the stdout of a command. Throws an Error when the command failed, else prints stderr as a warning
    printCommandOutput(command){
        if(command.stdout){
            console.log(command.stdout)
        }

        const failure = failureMessage(command)
        if(failure){
            console.log('FAILURE')
            throw new Error(failure)
        }else{
            console.log('OK')
            if(command.stderr){
                core.warning(command.stderr)
            }
        }
    }

    fileExists(path){
        return existsSync(path)
    }

    // Builds a vs solution
    buildSolutions(do_pack){
        // Iterate over all csproj and build them
        for(const csproj of this.csprojs){
            console.log(`Building project: ${csproj}`)
            if(do_pack){
                // Builds the solution and packs the nuget. Package will go next to csproj
                var buildCommand = this.executeCommand(`msbuild ${csproj} /t:Build /v:m /m /restore /p:Configuration=Release /p:PackageOutputPath=./ /t:Pack`)
            }else{
                // Just builds the solution, packing is handled by the nuspec
                var buildCommand = this.executeCommand(`msbuild ${csproj} /t:Build /v:m /m /restore /p:Configuration=Release`)
            }
        
            this.printCommandOutput(buildCommand)
        }

    }

    // Downloads an icon
    downloadIcon(){
        if(!this.icon_dst){
            throw new Error('You provided an icon source but no destination. Please provide a destination for your icon, else the nuget cannot be packed.')
        }else{
            var downloadCommand = this.executeCommand(`curl ${this.icon_src} -o ${this.icon_dst} --fail --silent --show-error`)
            this.printCommandOutput(downloadCommand)
            if(this.fileExists(this.icon_dst)){
                console.log("Succesfully retrieved package icon")
            }
        }
    }

    // Packs the nuget
    packNuget(){
        if(!this.version){
            // User did not specify version, we use the one in nuspec
            var packCommand = this.executeCommand(`nuget pack ${this.nuspec}`)
        }else{
            // User did specify a version, let's pack with it
            var packCommand = this.executeCommand(`nuget pack ${this.nuspec} -Version ${this.version}`)
        }
        
        this.printCommandOutput(packCommand)
    }

    // Pushes the nuget
    pushNuget(nupkg_path){
        if(this.use_symbols == 'true'){
            var pushCommand = this.executeCommand(`nuget push ${nupkg_path} ${this.nuget_key} -src ${this.nuget_feed} -SkipDuplicate`)
            this.printCommandOutput(pushCommand)
        }else{
            var pushCommand = this.executeCommand(`nuget push ${nupkg_path} ${this.nuget_key} -src ${this.nuget_feed} -NoSymbols -SkipDuplicate`)
            this.printCommandOutput(pushCommand)
        }
    }

    // Runs the job
    async run(){
        // Check nonsense inputs
        if(!this.nuspec && !this.csproj){
            throw new Error('You did not provide a nuspec or a csproj  file, I have nothing to pack here...')
        }

        const auth = selectAuth({
            nugetKey: this.nuget_key,
            nugetUser: this.nuget_user,
            nugetFeed: this.nuget_feed,
            env: process.env
        })

        // Retrieve icon
        if(this.icon_src){
            this.downloadIcon()
        }else{
            core.info('You did not specify any remote icon, moving to next step')
        }

        // Build solution
        if(this.csprojs.length > 0){
            if(!this.nuspec){
                this.buildSolutions(true)
            }else{
                this.buildSolutions(false)
            }
        }else{
            core.info('No csproj files specified, moving to next step')
        }

        // Pack the nuget
        // We only pack the nuget manually if the user has provided his own nuspec file
        // Otherwise, it means msbuild already took care of that
        if(this.nuspec){
            this.packNuget()
        }else{
            core.info('You did not provide any nuspec file, I\'m assuming msbuild created one. Moving on.')
        }

        // The key is valid for 1 hour, so request it after the build
        if(auth === 'oidc'){
            core.info('Requesting a short-lived API key from nuget.org')
            this.nuget_key = await requestNugetApiKey({ user: this.nuget_user, env: process.env, mask: core.setSecret })
        }

        // Push the nuget
        if(this.nuspec){
            this.pushNuget('*.nupkg')
        }else{
            this.pushNuget('.\\**\\*.nupkg')
        }
        
    }
}

new Action().run().catch(e => core.setFailed(e.message))

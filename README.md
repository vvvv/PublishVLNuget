# PublishNuget

A Github Action to publish VL packages
## Usage

Create a `main.yml` under `.github/workflows/` and add the following content

```yaml
# on push on master
on:
  push:
    branches:
      - master
    paths-ignore:
      - README.md

jobs:
  build:
    runs-on: windows-latest
    permissions:
      id-token: write
      contents: read
    steps:
    - name: Git Checkout
      uses: actions/checkout@master
    
    - name: Setup MSBuild.exe
      uses: microsoft/setup-msbuild@v1.3.1

    - name: Setup Nuget.exe
      uses: nuget/setup-nuget@v1
      
    - name: Publish VL Nuget
      uses: vvvv/PublishVLNuget@1.1.0
      with:
        csproj: your\file.csproj
        nuspec: yyy\YourPlugin.nuspec
        icon-src: url/icon.png
        icon-dst: zzz/icon.png
        nuget-user: ${{ secrets.NUGET_USER }}
```

This example uses Trusted Publishing. Before the first run, do the one-time setup in [Trusted Publishing](#trusted-publishing).

If your project has no solution and no external icon, simply use

```yaml
# [...]

    - name: Publish VL Nuget
      uses: vvvv/PublishVLNuget@1.1.0
      with:
        nuspec: yyy\YourPlugin.nuspec
        nuget-user: ${{ secrets.NUGET_USER }}
```

and remove the `Setup MSBuild.exe` step.

If your project contains multiple `csproj`, you can specify them in a comma separated list

```yaml
# [...]

    - name: Publish VL Nuget
      uses: vvvv/PublishVLNuget@1.1.0
      with:
        nuspec: yyy\YourPlugin.nuspec
        nuget-user: ${{ secrets.NUGET_USER }}
        csproj: 'your\first\file.csproj,your\second\file.csproj'
```

In the two short examples, the job also needs the `permissions` block of the main example.

## Trusted Publishing

Trusted Publishing lets the action get a short-lived nuget.org API key with GitHub OIDC. You do not keep a long-lived API key in a secret. Thus there is no long-lived key that can leak, and you do not have to renew a key when it expires.

Do this setup one time for each package repository:

1. On nuget.org, sign in, click your user name and select "Trusted Publishing". Add a policy with these fields:
   - The policy owner: you, or an organization of which you are a member.
   - "Repository Owner": the owner of the package repository on GitHub.
   - "Repository": the name of the package repository.
   - "Workflow File": the file name of the workflow that calls this action, for example `main.yml`. Do not write `.github/workflows/`.
   - "Environment": optional. Leave it empty when the workflow uses no GitHub environment.

   The policy names the repository and the workflow file of your package, not the repository of this action.
2. In the package repository on GitHub, add a secret `NUGET_USER`. Its value is your nuget.org profile name, not your email address.
3. Change the workflow. Add `permissions:` with `id-token: write` and `contents: read` to the job. Replace the `nuget-key` input with `nuget-user: ${{ secrets.NUGET_USER }}`. A `permissions` block sets each permission that it does not name to none, so `contents: read` is necessary for the checkout.
4. When a run succeeds, delete the old API key on nuget.org. Then delete the old secret in the package repository.

The action requests the key after the build, immediately before the push. The key is valid for 1 hour.

In this mode, the action fails before the build when the job does not have the permission `id-token: write`.

**nuget.org only:** Trusted Publishing is a service of nuget.org. The short-lived key is a nuget.org key. A different feed (GitHub Packages, Azure Artifacts, a private server) does not accept it. With a custom `nuget-feed`, use `nuget-key`. The action refuses `nuget-user` together with a custom feed.

**First run in 7 days:** A new policy for a private repository is "temporarily active" for 7 days. The first successful run of the workflow in that time makes the policy permanent. If there is no run in 7 days, the policy becomes inactive. You can start a new 7 day period on the Trusted Publishing page of nuget.org.

For more information, see [Trusted Publishing on nuget.org](https://learn.microsoft.com/en-us/nuget/nuget-org/trusted-publishing).

## API key

You can also use a long-lived API key. Use it when you push to a custom feed, or when you have no Trusted Publishing policy. Keep the key in a secret. The job does not need the `permissions` block.

```yaml
# [...]

    - name: Publish VL Nuget
      uses: vvvv/PublishVLNuget@1.1.0
      with:
        nuspec: yyy\YourPlugin.nuspec
        nuget-key: ${{ secrets.YOUR_NUGET_KEY }}
```

When you set `nuget-key` and `nuget-user`, the action uses `nuget-key`.

## Inputs

The following inputs can be used

| Input              | Description                                                                                                                                     |
|--------------------|-------------------------------------------------------------------------------------------------------------------------------------------------|
| nuspec             | Optional. The path to the `.nuspec` file.                                                                                                       |
| csproj             | Optional. A comma-separated list of csproj, if the project has any.                                                                             |
| icon-src           | Optional. An exteral source (url) for your nuget's icon, if the repo does not already have one.                                                 |
| icon-dst           | Mandatory if _icon_src_ is set. Useless otherwise. The icon's full path, as expected in your nuspec file.                                       |
| nuget-key          | Optional. Your secret API key to publish your package. It is not necessary when `nuget-user` is set. When both are set, `nuget-key` wins.       |
| nuget-user         | Optional. The nuget.org profile name (not the email address) of the person who made the Trusted Publishing policy. When it is set and `nuget-key` is empty, the action uses Trusted Publishing. The job needs the permission `id-token: write`. Works only with the nuget.org feed. |
| nuget-feed         | Optional. Sets the nuget feed to publish the nuget. Uses nuget.org's feed by default                                                            |
| use-symbols        | Optional. Allows to explicitly use symbols when packing the nuget. Defaults to `False`.                                                         |
| version            | Optional. If set, allows to override the version set in the nuspec file. Does not apply if packing with csproj, and must be valid semver                                                                                                                                                                 |

- If you specify a `.nuspec` file, its version, dependencies and files will be taken into account
- If you don't specify a `.nuspec`, we assume this information is set in your `.csproj` file
- If you specify both, the `.nuspec` wins
- If you specify a version, it will override the one from your nuspec. Only taken into account if using a `.nuspec`

## Notes

Keep in mind that paths in your `yml` files are relative to the repo's root. On the other hand, in the `nuspec`, they are relative to where the `nuspec` is.

The action stops at the first command that fails. A command fails when its exit code is not 0, or when the tool is not found. Text on stderr with exit code 0 is a warning. It does not fail the job.

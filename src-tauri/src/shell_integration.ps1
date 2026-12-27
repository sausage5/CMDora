# Runs after the user's profile. Marks where each command's output starts (C)
# and ends (D) with invisible OSC 133 sequences, so CMDora can copy the output
# of the last command. The prompt keeps its appearance. The current folder is
# reported with OSC 9;9, the sequence Windows Terminal uses.
# Each command gets a number, which the C mark and Claude Code's hook both report,
# so a response is only ever matched with the command it came from.
$global:__cmdoraPrompt = $function:prompt
$global:__cmdoraReadLine = $function:PSConsoleHostReadLine
$global:__cmdoraRun = 0
$global:__cmdoraPlugin = $false

# Whether a command line starts Claude Code, also through npx and similar tools,
# an alias or a function. Text that only mentions it does not count.
function global:__cmdoraIsClaude([string]$line, [int]$depth = 0) {
    $ast = [Management.Automation.Language.Parser]::ParseInput($line, [ref]$null, [ref]$null)
    $isCommand = { $args[0] -is [Management.Automation.Language.CommandAst] }
    foreach ($command in $ast.FindAll($isCommand, $true)) {
        $path = $command.GetCommandName()
        if (-not $path) { continue }
        $name = $path -replace '^.*[\\/]' -replace '\.(exe|cmd|bat|ps1)$'
        if ($name -eq 'claude') { return $true }
        $words = @($command.CommandElements | Select-Object -Skip 1 | ForEach-Object {
            if ($_ -is [Management.Automation.Language.StringConstantExpressionAst]) { $_.Value }
        })
        $package = $words -match '^@anthropic-ai/claude-code(@|$)'
        if ($name -in 'npx', 'pnpx', 'bunx' -and $package) { return $true }
        if ($name -in 'npm', 'pnpm', 'yarn', 'bun' -and $package -and
            $words[0] -in 'exec', 'x', 'dlx') { return $true }
        if ($name -eq 'node' -and $words -match '[\\/]claude-code[\\/]cli\S*$') { return $true }
        if ($depth -ge 3 -or $path -match '[\\/:]') { continue }
        $alias = Get-Item -LiteralPath "alias:$path" -ErrorAction Ignore
        $function = Get-Item -LiteralPath "function:$path" -ErrorAction Ignore
        $inner = if ($alias) { $alias.Definition } elseif ($function) { $function.Definition }
        if ($inner -and (__cmdoraIsClaude $inner ($depth + 1))) { return $true }
    }
    $false
}

# Loads CMDora's plugin into Claude Code while the file "on" exists. What the user
# puts in the variable stays there.
function global:__cmdoraSetPlugin {
    $plugin = $env:CMDORA_CLAUDE_PLUGIN
    if (-not $plugin) { return }
    $on = [IO.File]::Exists([IO.Path]::Combine($plugin, '..\on'))
    if ($on -eq $global:__cmdoraPlugin) { return }
    $global:__cmdoraPlugin = $on
    $others = @("$env:CLAUDE_CODE_PLUGIN_DIRS" -split ';' | Where-Object { $_ -and $_ -ne $plugin })
    $env:CLAUDE_CODE_PLUGIN_DIRS = (@($plugin | Where-Object { $on }) + $others) -join ';'
}

function global:prompt {
    $succeeded = $?
    $esc = [char]27; $bel = [char]7
    # Let prompts that show the last command's status still see a failure.
    if (-not $succeeded) { Write-Error 'failed' -ErrorAction Ignore }
    $text = @(& $global:__cmdoraPrompt)[0]
    if (-not $text) { $text = 'PS>' }
    $folder = if ($PWD.Provider.Name -eq 'FileSystem') { $PWD.ProviderPath }
    ('{0}]133;D{1}{0}]9;9;{3}{1}{0}]133;A{1}{2}{0}]133;B{1}' -f $esc, $bel, $text, $folder)
}

if ($global:__cmdoraReadLine) {
    function global:PSConsoleHostReadLine {
        $line = & $global:__cmdoraReadLine
        if ($line -match '\S') {
            $env:CMDORA_RUN = "$((++$global:__cmdoraRun))-$PID"
            __cmdoraSetPlugin
            $claude = [int](__cmdoraIsClaude $line)
            [Console]::Write("$([char]27)]133;C;run=$global:__cmdoraRun;claude=$claude$([char]7)")
        }
        $line
    }
}

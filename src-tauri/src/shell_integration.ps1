# Runs after the user's profile. Marks where each command's output starts (C)
# and ends (D) with invisible OSC 133 sequences, so CMDora can copy the output
# of the last command. The prompt keeps its appearance. The current folder is
# reported with OSC 9;9, the sequence Windows Terminal uses.
$global:__cmdoraPrompt = $function:prompt
$global:__cmdoraReadLine = $function:PSConsoleHostReadLine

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
        if ($line -match '\S') { [Console]::Write([char]27 + ']133;C' + [char]7) }
        $line
    }
}

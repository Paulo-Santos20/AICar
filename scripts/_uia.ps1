Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$root = [System.Windows.Automation.AutomationElement]::RootElement
$condition = New-Object System.Windows.Automation.PropertyCondition(
  [System.Windows.Automation.AutomationElement]::ClassNameProperty, "Chrome_WidgetWin_1")
$windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $condition)

foreach ($window in $windows) {
  $name = $window.Current.Name
  if (-not $name) { continue }
  "WINDOW: $name"
  $all = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants,
    [System.Windows.Automation.Condition]::TrueCondition)
  foreach ($el in $all) {
    $n = $el.Current.Name
    if ($n -match "Developer|Carregar|Load unpacked|extensions|Modo" ) {
      "  $($el.Current.ControlType.ProgrammaticName) | $n"
    }
  }
}

using UnrealBuildTool;

public class NomosLive : ModuleRules
{
	public NomosLive(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

		PrivateDependencyModuleNames.AddRange(new string[]
		{
			"Core",
			"CoreUObject",
			"Engine",
			"UnrealEd",
			"Slate",
			"SlateCore",
			"InputCore",
			"HTTP",
			"Json",
			"LevelEditor",
			"Projects",
			"EditorSubsystem",
			"ToolMenus",
		});
	}
}

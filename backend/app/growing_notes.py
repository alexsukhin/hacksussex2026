"""What each crop likes, from the hackathon version, with the claims checked and corrected.

The UV guides are the team's own numbers. They were labelled lux, but the sensor counts ultraviolet light. They
have no published source, so they are shown beside the reading and never used in the water advice.
"""
NOTES = {
    "wheat": (600, "Likes well-drained soil. Young plants stand frost, but flowering ones do not."),
    "barley": (650, "Give malting crops less nitrogen than feed crops. It suffers from dry soil at the same point as wheat."),
    "oats": (580, "Often said to like wet ground, but trials disagree, so keep the soil drained."),
    "potatoes": (500, "Thirsty and shallow-rooted, so it suffers early in dry soil. Avoid waterlogging."),
    "rapeseed": (700, "Needs nitrogen fertiliser. It is not a legume, so it cannot fix its own."),
    "sugar_beet": (600, "Has a long season. Deep roots help it through short dry spells."),
    "field_beans": (550, "Fixes its own nitrogen, so it rarely needs nitrogen fertiliser."),
    "peas": (580, "A cool-season crop for well-drained soil. Fixes its own nitrogen."),
    "maize": (750, "Needs warmth and plenty of light."),
    "other": (600, "GreenField has no water-use figures for other crops, so it shows readings but gives no advice."),
}

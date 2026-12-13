from srd_extract.languages import language_grant

ANY = {"categories": ["standard", "rare"]}


def test_class_features_grant_fixed_and_chosen_languages() -> None:
    assert language_grant(
        "You know Thieves’ Cant and one other language of your choice, which you choose from "
        "the language tables in “Character Creation.”"
    ) == {"languageIds": ["srd521.language.thieves-cant"], "choice": {"count": 1, **ANY}}
    assert language_grant(
        "Languages. You know two languages of your choice from the language tables."
    ) == {"languageIds": [], "choice": {"count": 2, **ANY}}
    assert language_grant("You know Druidic, the secret language of Druids.") == {
        "languageIds": ["srd521.language.druidic"]
    }


def test_other_features_grant_no_language() -> None:
    assert language_grant("You know how to strike subtly.") is None

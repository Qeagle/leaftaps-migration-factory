Feature: Quirks (hand-written migration of the synthetic TC900)

  Background:
    Given I am on the quirks page

  @tc-900
  Scenario: TC900 - Quirks
    When I save the form as "Babu"
    Then the banner shows "Saved"
    And the title is still right

package pages;

import org.openqa.selenium.By;

import hooks.TestNgHooks;
import io.cucumber.java.en.When;

public class EditLeadPage extends TestNgHooks{

	@When("Type company name in Edit Lead Page as (.*)$")
	public EditLeadPage typeCompanyName(String companyName) {
		type(getDriver().findElement(By.id("updateLeadForm_companyName")), companyName);
		return this;
	}

	@When("Type first name in Edit Lead Page as (.*)$")
	public EditLeadPage typeFirstName(String firstName) {
		type(getDriver().findElement(By.id("updateLeadForm_firstName")), firstName);
		return this;
	}

	@When("Type last name in Edit Lead Page as (.*)$")
	public EditLeadPage typeLastName(String lastName) {
		type(getDriver().findElement(By.id("updateLeadForm_lastName")), lastName);
		return this;
	}

	@When("Type department in Edit Lead Page as (.*)$")
	public EditLeadPage typeDepartment(String department) {
		type(getDriver().findElement(By.id("updateLeadForm_departmentName")), department);
		return this;
	}

	@When("Type description in Edit Lead Page as (.*)$")
	public EditLeadPage typeDescription(String description) {
		type(getDriver().findElement(By.id("updateLeadForm_description")), description);
		return this;
	}

	@When("Click Update button in Edit Lead Page")
	public ViewLeadPage clickUpdate() {
		click(getDriver().findElement(By.xpath("//input[@value='Update']")));
		return new ViewLeadPage();
	}

}

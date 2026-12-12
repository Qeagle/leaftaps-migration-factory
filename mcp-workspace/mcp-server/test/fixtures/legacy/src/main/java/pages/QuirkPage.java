package pages;

import java.time.Duration;

import org.openqa.selenium.By;
import org.openqa.selenium.StaleElementReferenceException;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.openqa.selenium.support.ui.WebDriverWait;

import hooks.TestNgHooks;

// Synthetic fixture page object: packs the Selenium problems real suites have.
public class QuirkPage extends TestNgHooks {

	public QuirkPage openMerge() throws InterruptedException {
		click(getDriver().findElement(By.xpath("//div[3]/a[2]")));
		Thread.sleep(2000);
		switchToWindow(1);
		return this;
	}

	public QuirkPage pickStatus(String status) {
		selectDropDownUsingVisibleText(getDriver().findElement(By.id("statusId")), status);
		return this;
	}

	public QuirkPage retryClick() {
		try {
			click(getDriver().findElement(By.name("save")));
		} catch (StaleElementReferenceException e) {
			click(getDriver().findElement(By.name("save")));
		}
		new WebDriverWait(getDriver(), Duration.ofSeconds(15)).until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector(".done")));
		acceptAlert();
		return this;
	}

	public QuirkPage verifyBanner(String expected) {
		verifyExactText(getDriver().findElement(By.id("banner")), expected);
		verifyDisplayed(getDriver().findElement(By.linkText("Done")));
		return this;
	}

	public QuirkPage typeUnsafe(String value) {
		type(getDriver().findElement(By.id(value)), value);
		return this;
	}
}

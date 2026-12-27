import { auth, loginUser, resetPassword, signInWithToken, submitSettingsData, fetchUserProfile } from "./firebase";
import { mountGoogleSignIn } from "./google_signin";
import { appCheckHeaders } from "./app_check";
import { showToast } from "./toast";
import { serverUrl } from "./server_url";
const SERVER_URL = serverUrl();
let emailFinal = '';
let passFinal = '';
let otpAttempts = 0;
const MAX_OTP_ATTEMPTS = 3;

function checkVerificationButton() {
    const username = document.getElementById('js-username').value.trim();
    const email = document.getElementById('js-email').value.trim();
    const pass = document.getElementById('js-password').value.trim();
    const buttonVerification = document.getElementById('js-email-verify');

    if (username && email && pass){ buttonVerification.disabled = false; }
    else { buttonVerification.disabled = true; }
}

function checkSignInButton(){
    const verification = document.getElementById('js-verification-code').value.trim();
    const buttonSignUp = document.getElementById('js-signup-submit');
    if(verification){  buttonSignUp.disabled = false; }
    else{ buttonSignUp.disabled = true; }
}

function showMessage(anchorEl, message, type = 'error') {
    const container = anchorEl.closest('.c-actions') ?? anchorEl;
    let msg = document.getElementById('auth-inline-msg');
    if (!msg) {
        msg = document.createElement('small');
        msg.id = 'auth-inline-msg'; 
        container.insertAdjacentElement('afterend', msg); //beforebegin, afterbegin, beforeend, afterend
    }
    msg.className = `auth-inline-msg auth-inline-msg--${type}`;
    msg.textContent = message;
}

function clearMessage(anchorEl) {
    let msg = document.getElementById('auth-inline-msg');
    if (!msg) {
        const container = anchorEl.closest('.c-actions') ?? anchorEl;
        msg = container.nextElementSibling;
    }
    if (msg && msg.classList.contains('auth-inline-msg')) msg.remove();
}

function resetSignUpForm() {
    otpAttempts = 0;
    emailFinal = '';
    passFinal = '';
    document.getElementById('js-username').value = '';
    document.getElementById('js-email').value = '';
    document.getElementById('js-password').value = '';
    document.getElementById('js-verification-code').value = '';

    const buttonVerification = document.getElementById('js-email-verify');
    const buttonSignUp = document.getElementById('js-signup-submit');
    buttonVerification.disabled = true;
    buttonVerification.textContent = 'E-Mail Verification';
    buttonVerification.classList.add('is-active');
    buttonSignUp.disabled = true;
    buttonSignUp.textContent = 'Sign Up';
    buttonSignUp.classList.remove('is-active');

    const msg = document.getElementById('auth-inline-msg');
    if (msg) msg.textContent = '';
}

function startResendCountdown(buttonVerification) {
    let seconds = 60;
    buttonVerification.disabled = true;
    buttonVerification.textContent = `Resend in ${seconds}s`;
    const interval = setInterval(() => {
        seconds--;
        if (seconds <= 0) {
            clearInterval(interval);
            buttonVerification.classList.add('is-active');
            buttonVerification.disabled = false;
            buttonVerification.textContent = 'Resend Code';
        } else {
            buttonVerification.textContent = `Resend in ${seconds}s`;
        }
    }, 1000);
}

function ifButtonIsClicked(){
    const buttonVerification = document.getElementById('js-email-verify');
    const buttonSignUp = document.getElementById('js-signup-submit');
    const buttonSignUpText = buttonSignUp.textContent;

    document.getElementById('signUp-form').addEventListener('submit', async function(e){
        e.preventDefault();
        emailFinal = document.getElementById('js-email').value.trim();
        passFinal = document.getElementById('js-password').value.trim();

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(emailFinal)) {
            showMessage(buttonVerification, 'Please enter a valid email address.');
            return;
        }
        if (passFinal.length < 8) {
            showMessage(buttonVerification, 'Password must be at least 8 characters.');
            return;
        }

        clearMessage(buttonVerification);
        buttonVerification.disabled = true;
        buttonVerification.textContent = 'Sending… Check Your Email';

        try {
            const response = await fetch(`${SERVER_URL}/api/send-otp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...await appCheckHeaders() },
                body: JSON.stringify({ email: emailFinal })
            });
            const data = await response.json();
            if (response.ok) {
                otpAttempts = 0;
                buttonSignUp.classList.add('is-active');
                buttonVerification.classList.remove('is-active');
                buttonSignUp.disabled = true;
                showMessage(buttonVerification, 'Code sent! Check your inbox.', 'success');
                startResendCountdown(buttonVerification);
            } else {
                showMessage(buttonVerification, data.error || 'Failed to send verification code.');
                buttonVerification.disabled = false;
                buttonVerification.classList.add('is-active');
            }
        } catch {
            showMessage(buttonVerification, 'Could not connect to server. Please try again.');
            buttonVerification.disabled = false;
            buttonVerification.classList.add('is-active');
        }
    });

    document.getElementById('js-otp-form').addEventListener('submit', async function(e){
        e.preventDefault();

        if (otpAttempts >= MAX_OTP_ATTEMPTS) {
            showMessage(buttonSignUp, 'Too many incorrect attempts. Please request a new code.');
            return;
        }

        const verificationInput = document.getElementById('js-verification-code').value.trim();
        buttonSignUp.disabled = true;
        buttonSignUp.textContent = 'Verifying…';

        try {
            // OTP is verified server-side, never compare it on the frontend.
            const verifyResponse = await fetch(`${SERVER_URL}/api/verify-otp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...await appCheckHeaders() },
                body: JSON.stringify({ email: emailFinal, otp: verificationInput, password: passFinal })
            });

            const isJson = verifyResponse.headers.get('Content-Type')?.includes('application/json');
            const verifyData = isJson ? await verifyResponse.json() : {};

            if (!verifyResponse.ok) {
                if (verifyData.error && verifyData.error !== 'Incorrect code') {
                    showMessage(buttonSignUp, verifyData.error);
                    buttonSignUp.textContent = buttonSignUpText;
                    buttonSignUp.disabled = false;
                    return;
                }

                otpAttempts++;
                const remaining = MAX_OTP_ATTEMPTS - otpAttempts;
                showMessage(
                    buttonSignUp,
                    remaining > 0 ? `Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.` : 'Too many incorrect attempts. Please request a new code.'
                );
                buttonSignUp.textContent = buttonSignUpText;
                buttonSignUp.disabled = remaining <= 0;
                if (remaining <= 0) setTimeout(resetSignUpForm, 3000);
                return;
            }

            clearMessage(buttonSignUp);
            buttonSignUp.textContent = 'Creating Account…';
            await signInWithToken(verifyData.token);
            buttonSignUp.textContent = 'Account Successfully Created';
        } catch (error) {
            showMessage(buttonSignUp, error.message || 'Failed to create account. Please try again.');
            buttonSignUp.textContent = buttonSignUpText;
            buttonSignUp.disabled = false;
        }
    });
}

export function initSignUpLogic(){
    checkVerificationButton();
    ifButtonIsClicked();
    const inputs = ['js-username', 'js-email', 'js-password'];
    inputs.forEach(id => {
        document.getElementById(id).addEventListener('input', checkVerificationButton);
    });
    document.getElementById('js-verification-code').addEventListener('input', checkSignInButton);
    mountGoogleSignIn('js-google-signin', 'signup_with');

    const submitSettingButton = document.getElementById('js-submit-setting');
    if(submitSettingButton){
        submitSettingButton.addEventListener('click', submitSettingForm);
    }
}

async function submitSettingForm(){
    const submitSettingButton = document.getElementById('js-submit-setting');

    const formData = {
        username: document.getElementById('js-username')?.value.trim() || auth.currentUser?.displayName || '',
        businessName: document.getElementById('business-name').value,
        businessAddress: document.getElementById('business-address').value,
        businessPhone: document.getElementById('business-phone').value,
        businessInst: document.getElementById('business-instagram').value,
        businessEmail: document.getElementById('business-email').value,
        currency: document.getElementById('step-currency').value,
        tax_rate: document.getElementById('tax-rate').value,
        invoice_prefix: document.getElementById('invoice-prefix').value,
        paper_size: document.getElementById('paper-size').value,
        receipt_footer: document.getElementById('receipt-footer-message').value,
    }

    const originalText = submitSettingButton.textContent;
    submitSettingButton.textContent = "saving...";
    submitSettingButton.disabled = true;

    try {
        await submitSettingsData(formData);
        submitSettingButton.textContent = "Submit Successfully";
        setTimeout(() => { window.location.reload();}, 800 );
    } catch (error) {
        console.error("Submitting failed:", error);
        showToast(error?.message || 'Submitting failed', 'error');
        submitSettingButton.disabled = false;
        submitSettingButton.textContent = originalText;
    }
}

const LOGIN_ERRORS = {
    'auth/invalid-credential': 'Incorrect email or password.',
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/too-many-requests': 'Too many attempts. Please try again later.',
    'auth/network-request-failed': 'Could not connect. Check your internet connection.',
    'auth/user-disabled': 'This account is disabled.',
};
function loginErrorMessage(error) {return LOGIN_ERRORS[error?.code] || 'Could not log in. Please try again.';}

export function initUserLogin() {
    const loginForm = document.getElementById('login-form');
    const loginButton = document.getElementById('js-login-submit');
    const emailInput = document.getElementById('js-login-identifier');
    const passwordInput = document.getElementById('js-login-password');

    if (!loginForm || !loginButton || !emailInput || !passwordInput) return;

    const validate = () => {
        const hasValues = emailInput.value.trim() && passwordInput.value.trim();
        loginButton.disabled = !hasValues;
    };

    emailInput.addEventListener('input', validate);
    passwordInput.addEventListener('input', validate);
    validate(); 

    mountGoogleSignIn('js-google-login', 'signin_with');

    const forgotLink = document.getElementById('js-forgot-password');
    let resetPending = false;
    forgotLink?.addEventListener('click', async (e) => {
        e.preventDefault();
        if (resetPending) {return;}

        const email = emailInput.value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            showMessage(loginButton, 'Enter your email address first.');
            emailInput.focus();
            return;
        }

        clearMessage(loginButton);
        resetPending = true;
        const originalText = forgotLink.textContent;
        forgotLink.textContent = 'Sending...';
        forgotLink.setAttribute('aria-disabled', 'true');
        const sentMessage = `If an account exists for ${email}, we sent a link to reset your password. Check your inbox and your spam folder.`;
        try {
            await resetPassword(email);
            showMessage(loginButton, sentMessage, 'success');
        } catch (error) {
            // Never reveal whether the email has an account.
            if (error?.code === 'auth/user-not-found') {showMessage(loginButton, sentMessage, 'success');}
            else {
                console.error("Password reset failed:", error);
                showMessage(loginButton, error?.code === 'auth/too-many-requests' ? 'Too many attempts. Please try again later.' : 'Could not send the reset email. Please try again.');
            }
        } finally {
            resetPending = false;
            forgotLink.textContent = originalText;
            forgotLink.removeAttribute('aria-disabled');
        }
    });

    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const email = emailInput.value.trim();
        const password = passwordInput.value;

        clearMessage(loginButton);
        const originalText = loginButton.textContent;
        loginButton.textContent = "Verifying...";
        loginButton.disabled = true;

        try {
            await loginUser(email, password);
        } catch (error) {
            console.error("Sign in failed:", error);
            showMessage(loginButton, loginErrorMessage(error));
            loginButton.disabled = false;
            loginButton.textContent = originalText;
            return;
        }

        // Login succeeded — surface a friendly notice if the business profile is missing,
        // so the user understands why they're being routed back into the setup wizard.
        try {
            const profile = await fetchUserProfile(auth.currentUser.uid);
            if (!profile) {
                showToast('Please complete your business profile setup to continue.', 'info');
            }
        } catch (err) {
            console.warn('Profile check after login failed:', err);
        }
    });
}
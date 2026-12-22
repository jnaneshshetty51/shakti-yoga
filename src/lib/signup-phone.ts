/** A format check only. Signup does not verify ownership or carrier type. */
export function signupPhoneError(value: unknown): string | null {
    if (value == null || (typeof value === 'string' && !value.trim())) {
        return 'Mobile number is required.';
    }
    if (typeof value !== 'string') return 'Enter a valid mobile number.';
    const phone = value.trim();
    const digits = phone.replace(/[^0-9]/g, '');
    if (phone.length > 40 || !/^\+?[0-9() .-]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
        return 'Enter a valid mobile number. Include your country code if outside India.';
    }
    return null;
}

//! Portable math for decision paths.
//!
//! `f64::ln`, `exp`, `powf` call the platform libm, whose last-bit rounding may differ between
//! native targets and wasm32. The functions here only use IEEE-754 `+ - * /` (correctly rounded
//! everywhere, and Rust never contracts them into FMA), so their results are bit-identical on
//! every platform. `f64::sqrt` is also correctly rounded by IEEE-754 and may be used directly.

const LN2: f64 = std::f64::consts::LN_2;
const LN10: f64 = std::f64::consts::LN_10;

/// Natural logarithm of a positive, finite, normal `x` (accuracy ~1e-15 relative).
/// Returns `f64::NEG_INFINITY` for `x <= 0` and `NaN` for non-finite input.
pub fn ln(x: f64) -> f64 {
    if x.is_nan() || x.is_infinite() {
        return f64::NAN;
    }
    if x <= 0.0 {
        return f64::NEG_INFINITY;
    }
    let mut x = x;
    let mut exp_adjust = 0i64;
    if !x.is_normal() {
        // Subnormal: scale into the normal range first (exact multiplication by 2^54).
        x *= 18_014_398_509_481_984.0;
        exp_adjust = -54;
    }
    let bits = x.to_bits();
    let mut e = ((bits >> 52) & 0x7ff) as i64 - 1023 + exp_adjust;
    // Mantissa in [1, 2).
    let mut m = f64::from_bits((bits & ((1u64 << 52) - 1)) | (1023u64 << 52));
    if m > std::f64::consts::SQRT_2 {
        m *= 0.5;
        e += 1;
    }
    // ln(m) = 2 atanh(z), z = (m - 1) / (m + 1), |z| <= 0.172.
    let z = (m - 1.0) / (m + 1.0);
    let z2 = z * z;
    let mut term = z;
    let mut sum = 0.0;
    let mut k = 1.0;
    for _ in 0..14 {
        sum += term / k;
        term *= z2;
        k += 2.0;
    }
    e as f64 * LN2 + 2.0 * sum
}

/// Exponential function. Returns `0.0` / `f64::INFINITY` outside the range of `f64`.
pub fn exp(x: f64) -> f64 {
    if x.is_nan() {
        return f64::NAN;
    }
    if x > 709.0 {
        return f64::INFINITY;
    }
    if x < -708.0 {
        return 0.0;
    }
    // x = k ln2 + r with |r| <= ln2 / 2, so exp(x) = 2^k exp(r).
    let k = (x / LN2).round();
    let r = x - k * LN2;
    let mut term = 1.0;
    let mut sum = 1.0;
    let mut n = 1.0;
    for _ in 0..17 {
        term *= r / n;
        sum += term;
        n += 1.0;
    }
    sum * f64::from_bits(((k as i64 + 1023) as u64) << 52)
}

/// Base-10 logarithm built on [`ln`].
pub fn log10(x: f64) -> f64 {
    ln(x) / LN10
}

/// Rounds to `digits` decimals (for stable, readable JSON). `round` is exact in IEEE-754.
pub fn round_to(x: f64, digits: u32) -> f64 {
    let mut p = 1.0;
    for _ in 0..digits {
        p *= 10.0;
    }
    (x * p).round() / p
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ln_matches_std_closely() {
        let mut x = 1e-300;
        while x < 1e300 {
            let a = ln(x);
            let b = x.ln();
            assert!(
                (a - b).abs() <= 1e-15 * b.abs().max(1.0),
                "ln({x}) = {a} vs {b}"
            );
            x *= 1.7;
        }
        for n in 1..5000u32 {
            let x = n as f64;
            assert!((ln(x) - x.ln()).abs() < 1e-13);
        }
        assert_eq!(ln(1.0), 0.0);
        assert!((ln(f64::MIN_POSITIVE / 8.0) - (f64::MIN_POSITIVE / 8.0).ln()).abs() < 1e-12);
        assert_eq!(ln(0.0), f64::NEG_INFINITY);
        assert!(ln(f64::NAN).is_nan());
    }

    #[test]
    fn exp_matches_std_closely() {
        let mut x = -700.0;
        while x < 700.0 {
            let (a, b) = (exp(x), x.exp());
            assert!((a - b).abs() <= 1e-13 * b, "exp({x}) = {a} vs {b}");
            x += 0.37;
        }
        assert_eq!(exp(0.0), 1.0);
        assert_eq!(exp(-1000.0), 0.0);
        assert_eq!(exp(1000.0), f64::INFINITY);
    }

    #[test]
    fn log10_and_round() {
        assert!((log10(1000.0) - 3.0).abs() < 1e-14);
        assert_eq!(round_to(0.123456, 4), 0.1235);
    }
}

//! Mathematical calculation functions and expressions.

use crate::compat::Feature;
use crate::error::{ParserError, PrinterError};
use crate::macros::enum_property;
use crate::printer::Printer;
use crate::targets::{should_compile, Browsers};
use crate::traits::private::AddInternal;
use crate::traits::{IsCompatible, Parse, Sign, ToCss, TryMap, TryOp, TrySign};
#[cfg(feature = "visitor")]
use crate::visitor::Visit;
use cssparser::*;
use std::cmp::Ordering;

use super::angle::Angle;
use super::length::Length;
use super::number::CSSNumber;
use super::percentage::Percentage;
use super::time::Time;

/// A CSS [math function](https://www.w3.org/TR/css-values-4/#math-function).
///
/// Math functions may be used in most properties and values that accept numeric
/// values, including lengths, percentages, angles, times, etc.
#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(feature = "visitor", derive(Visit))]
#[cfg_attr(
  feature = "serde",
  derive(serde::Serialize, serde::Deserialize),
  serde(tag = "type", content = "value", rename_all = "kebab-case")
)]
#[cfg_attr(feature = "jsonschema", derive(schemars::JsonSchema))]
#[cfg_attr(feature = "into_owned", derive(static_self::IntoOwned))]
pub enum MathFunction<V> {
  /// The [`calc()`](https://www.w3.org/TR/css-values-4/#calc-func) function.
  Calc(Calc<V>),
  /// The [`min()`](https://www.w3.org/TR/css-values-4/#funcdef-min) function.
  Min(Vec<Calc<V>>),
  /// The [`max()`](https://www.w3.org/TR/css-values-4/#funcdef-max) function.
  Max(Vec<Calc<V>>),
  /// The [`clamp()`](https://www.w3.org/TR/css-values-4/#funcdef-clamp) function.
  Clamp(Calc<V>, Calc<V>, Calc<V>),
  /// The [`round()`](https://www.w3.org/TR/css-values-4/#funcdef-round) function.
  Round(RoundingStrategy, Calc<V>, Calc<V>),
  /// The [`rem()`](https://www.w3.org/TR/css-values-4/#funcdef-rem) function.
  Rem(Calc<V>, Calc<V>),
  /// The [`mod()`](https://www.w3.org/TR/css-values-4/#funcdef-mod) function.
  Mod(Calc<V>, Calc<V>),
  /// The [`abs()`](https://drafts.csswg.org/css-values-4/#funcdef-abs) function.
  Abs(Calc<V>),
  /// The [`sign()`](https://drafts.csswg.org/css-values-4/#funcdef-sign) function.
  Sign(Calc<V>),
  /// The [`hypot()`](https://drafts.csswg.org/css-values-4/#funcdef-hypot) function.
  Hypot(Vec<Calc<V>>),
  /// The tree-dependent, number-valued sibling functions.
  SiblingCount,
  /// The one-based index among element siblings.
  SiblingIndex,
  /// A dimension-independent interpolation progress calculation.
  Progress(Progress),
  /// A random numeric value whose selection is deferred until evaluation.
  Random(RandomKey, Vec<Calc<V>>),
}

/// A validated sharing key, stored in canonical CSS independently of the numeric arguments.
#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(feature = "visitor", derive(Visit))]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "jsonschema", derive(schemars::JsonSchema))]
#[cfg_attr(feature = "into_owned", derive(static_self::IntoOwned))]
pub struct RandomKey(String);

impl RandomKey {
  #[cfg_attr(target_arch = "wasm32", inline(never))]
  pub(super) fn parse<'i, 't>(input: &mut Parser<'i, 't>) -> Result<Self, ParseError<'i, ParserError<'i>>> {
    if input.try_parse(|input| input.expect_ident_matching("auto")).is_ok() {
      input.expect_comma()?;
      return Ok(Self::auto());
    }
    if input.try_parse(|input| input.expect_ident_matching("fixed")).is_ok() {
      let css = if let Ok(value) = input.try_parse(Parser::expect_number) {
        if !(0.0..=1.0).contains(&value) {
          return Err(input.new_custom_error(ParserError::InvalidValue));
        }
        value.to_string()
      } else {
        let value = Calc::<CSSNumber>::parse(input)?;
        if !value.resolves_to_number() {
          return Err(input.new_custom_error(ParserError::InvalidValue));
        }
        let value = if let Calc::Number(_) = value {
          Calc::Function(Box::new(MathFunction::Calc(value)))
        } else {
          value
        };
        value.to_css_string(Default::default()).map_err(|_| input.new_custom_error(ParserError::InvalidValue))?
      };
      input.expect_comma()?;
      return Ok(Self(format!("fixed {css}")));
    }
    let mut name = None;
    let mut property = None;
    let mut element_scoped = false;
    loop {
      let identifier = input.expect_ident_cloned()?;
      if identifier.starts_with("--") && name.is_none() {
        name = Some(identifier);
      } else if identifier.eq_ignore_ascii_case("element-scoped") && !element_scoped {
        element_scoped = true;
      } else if property.is_none() && identifier.starts_with("ua-") {
        property = Some(identifier);
      } else {
        return Err(input.new_custom_error(ParserError::InvalidValue));
      }
      if input.try_parse(|input| input.expect_comma()).is_ok() {
        break;
      }
    }
    let mut css = String::new();
    for part in [name.as_deref(), element_scoped.then_some("element-scoped"), property.as_deref()].into_iter().flatten() {
      if !css.is_empty() {
        css.push(' ');
      }
      serialize_identifier(part, &mut css).expect("writing to a String never fails");
    }
    Ok(Self(css))
  }

  pub(super) fn auto() -> Self {
    Self(String::new())
  }

  #[cfg_attr(target_arch = "wasm32", inline(never))]
  pub(super) fn write<W: std::fmt::Write>(&self, dest: &mut Printer<W>) -> Result<(), PrinterError> {
    if !self.0.is_empty() {
      dest.write_str(&self.0)?;
      dest.delim(',', false)?;
    }
    Ok(())
  }
}

/// Typed progress arguments are independent of the enclosing property's dimension.
#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(feature = "visitor", derive(Visit))]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "jsonschema", derive(schemars::JsonSchema))]
#[cfg_attr(feature = "into_owned", derive(static_self::IntoOwned))]
pub enum Progress {
  /// Numbers or compatible lengths, including unresolved relative lengths.
  Length([Calc<Length>; 3]),
  /// Angles.
  Angle([Calc<Angle>; 3]),
  /// Times.
  Time([Calc<Time>; 3]),
  /// Percentages, with no property-dependent percentage hint.
  Percentage([Calc<Percentage>; 3]),
  /// Frequencies normalized to hertz.
  Frequency([Calc<ProgressFrequency>; 3]),
  /// Resolutions normalized to dots per pixel.
  Resolution([Calc<ProgressResolution>; 3]),
}

// These dimensions have no element-dependent units. Keep them typed while
// sharing the calculation grammar, including nested math and sibling values.
macro_rules! progress_dimension {
  ($name:ident, $unit:literal, $($input:literal => $scale:expr),+ $(,)?) => {
    #[doc = concat!("A canonical ", $unit, " value in a progress calculation.")]
    #[derive(Debug, Clone, PartialEq, PartialOrd)]
    #[cfg_attr(feature = "visitor", derive(Visit))]
    #[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
    #[cfg_attr(feature = "jsonschema", derive(schemars::JsonSchema))]
    #[cfg_attr(feature = "into_owned", derive(static_self::IntoOwned))]
    pub struct $name(f32);
    impl<'i> Parse<'i> for $name {
      fn parse<'t>(input: &mut Parser<'i, 't>) -> Result<Self, ParseError<'i, ParserError<'i>>> {
        let token = input.next()?.clone();
        if let Token::Dimension { value, ref unit, .. } = token {
          $(if unit.eq_ignore_ascii_case($input) { return Ok(Self(value * $scale)); })+
        }
        Err(input.new_unexpected_token_error(token))
      }
    }
    impl ToCss for $name {
      fn to_css<W: std::fmt::Write>(&self, dest: &mut Printer<W>) -> Result<(), PrinterError> {
        super::length::serialize_dimension(self.0, $unit, dest)
      }
    }
    impl std::ops::Mul<f32> for $name {
      type Output = Self;
      fn mul(self, value: f32) -> Self { Self(self.0 * value) }
    }
    impl AddInternal for $name { fn add(self, other: Self) -> Self { Self(self.0 + other.0) } }
    impl crate::traits::Op for $name {
      fn op<F: FnOnce(f32, f32) -> f32>(&self, other: &Self, op: F) -> Self { Self(op(self.0, other.0)) }
      fn op_to<T, F: FnOnce(f32, f32) -> T>(&self, other: &Self, op: F) -> T { op(self.0, other.0) }
    }
    impl crate::traits::Map for $name { fn map<F: FnOnce(f32) -> f32>(&self, op: F) -> Self { Self(op(self.0)) } }
    impl Sign for $name { fn sign(&self) -> f32 { self.0.sign() } }
    impl From<$name> for Calc<$name> { fn from(value: $name) -> Self { Self::Value(Box::new(value)) } }
    impl TryFrom<Calc<$name>> for $name {
      type Error = ();
      fn try_from(value: Calc<Self>) -> Result<Self, ()> { match value { Calc::Value(value) => Ok(*value), _ => Err(()) } }
    }
    super::angle::impl_try_from_angle!($name);
  };
}
progress_dimension!(ProgressFrequency, "hz", "hz" => 1.0, "khz" => 1000.0);
progress_dimension!(ProgressResolution, "dppx", "dppx" => 1.0, "x" => 1.0, "dpi" => 1.0 / 96.0, "dpcm" => 2.54 / 96.0);

impl Progress {
  fn parse<'i, 't>(input: &mut Parser<'i, 't>) -> Result<(Self, Option<f32>), ParseError<'i, ParserError<'i>>> {
    macro_rules! parse_arguments {
      ($ty:ty, $variant:ident, $number:expr) => {
        if let Ok(args) = input.try_parse(|input| {
          let a = Calc::<$ty>::parse_sum(input, &|_| None, false)?;
          input.expect_comma()?;
          let b = Calc::<$ty>::parse_sum(input, &|_| None, false)?;
          input.expect_comma()?;
          let c = Calc::<$ty>::parse_sum(input, &|_| None, false)?;
          input.expect_exhausted()?;
          let args = [a, b, c];
          if common_resolved_type(&args).is_none() {
            return Err(input.new_custom_error(ParserError::InvalidValue));
          }
          Ok(args)
        }) {
          let number = |value: &Calc<$ty>| match value {
            Calc::Number(value) => Some(*value),
            Calc::Value(value) => ($number)(value),
            _ => None,
          };
          let resolved = match (number(&args[0]), number(&args[1]), number(&args[2])) {
            (Some(value), Some(start), Some(end)) => Some(((value - start) / (end - start)).clamp(0.0, 1.0)),
            _ => match (&args[0], &args[1], &args[2]) {
              (Calc::Value(value), Calc::Value(start), Calc::Value(end)) => {
                value.try_op(start, |a, b| a - b).and_then(|distance| {
                  end
                    .try_op(start, |a, b| a - b)
                    .and_then(|range| distance.try_op_to(&range, |a, b| (a / b).clamp(0.0, 1.0)))
                })
              }
              _ => None,
            },
          };
          return Ok((Self::$variant(args), resolved));
        }
      };
    }
    parse_arguments!(Length, Length, |v: &Length| v.to_px());
    parse_arguments!(Angle, Angle, |v: &Angle| Some(v.to_degrees()));
    parse_arguments!(Time, Time, |v: &Time| Some(v.to_ms()));
    parse_arguments!(Percentage, Percentage, |v: &Percentage| Some(v.0));
    parse_arguments!(ProgressFrequency, Frequency, |v: &ProgressFrequency| Some(v.0));
    parse_arguments!(ProgressResolution, Resolution, |v: &ProgressResolution| Some(v.0));
    Err(input.new_custom_error(ParserError::InvalidValue))
  }

  fn write_argument<W: std::fmt::Write>(&self, index: usize, dest: &mut Printer<W>) -> Result<(), PrinterError> {
    match self {
      Self::Length(args) => args[index].to_css(dest),
      Self::Angle(args) => args[index].to_css(dest),
      Self::Time(args) => args[index].to_css(dest),
      Self::Percentage(args) => args[index].to_css(dest),
      Self::Frequency(args) => args[index].to_css(dest),
      Self::Resolution(args) => args[index].to_css(dest),
    }
  }
}

impl<V: IsCompatible> IsCompatible for MathFunction<V> {
  fn is_compatible(&self, browsers: Browsers) -> bool {
    match self {
      MathFunction::SiblingCount
      | MathFunction::SiblingIndex
      | MathFunction::Progress(_)
      | MathFunction::Random(..) => false,
      MathFunction::Calc(v) => Feature::CalcFunction.is_compatible(browsers) && v.is_compatible(browsers),
      MathFunction::Min(v) => {
        Feature::MinFunction.is_compatible(browsers) && v.iter().all(|v| v.is_compatible(browsers))
      }
      MathFunction::Max(v) => {
        Feature::MaxFunction.is_compatible(browsers) && v.iter().all(|v| v.is_compatible(browsers))
      }
      MathFunction::Clamp(a, b, c) => {
        Feature::ClampFunction.is_compatible(browsers)
          && a.is_compatible(browsers)
          && b.is_compatible(browsers)
          && c.is_compatible(browsers)
      }
      MathFunction::Round(_, a, b) => {
        Feature::RoundFunction.is_compatible(browsers) && a.is_compatible(browsers) && b.is_compatible(browsers)
      }
      MathFunction::Rem(a, b) => {
        Feature::RemFunction.is_compatible(browsers) && a.is_compatible(browsers) && b.is_compatible(browsers)
      }
      MathFunction::Mod(a, b) => {
        Feature::ModFunction.is_compatible(browsers) && a.is_compatible(browsers) && b.is_compatible(browsers)
      }
      MathFunction::Abs(v) => Feature::AbsFunction.is_compatible(browsers) && v.is_compatible(browsers),
      MathFunction::Sign(v) => Feature::SignFunction.is_compatible(browsers) && v.is_compatible(browsers),
      MathFunction::Hypot(v) => {
        Feature::HypotFunction.is_compatible(browsers) && v.iter().all(|v| v.is_compatible(browsers))
      }
    }
  }
}

enum_property! {
  /// A [rounding strategy](https://www.w3.org/TR/css-values-4/#typedef-rounding-strategy),
  /// as used in the `round()` function.
  pub enum RoundingStrategy {
    /// Round to the nearest integer.
    Nearest,
    /// Round up (ceil).
    Up,
    /// Round down (floor).
    Down,
    /// Round toward zero (truncate).
    ToZero,
  }
}

impl Default for RoundingStrategy {
  fn default() -> Self {
    RoundingStrategy::Nearest
  }
}

fn round(value: f32, to: f32, strategy: RoundingStrategy) -> f32 {
  let to = to.abs();
  let v = value / to;
  match strategy {
    RoundingStrategy::Down => v.floor() * to,
    RoundingStrategy::Up => v.ceil() * to,
    // CSS chooses the upper multiple at a tie, including for negative inputs.
    RoundingStrategy::Nearest if v.fract() == -0.5 => v.ceil() * to,
    RoundingStrategy::Nearest => v.round() * to,
    RoundingStrategy::ToZero => v.trunc() * to,
  }
}

fn modulo(a: f32, b: f32) -> f32 {
  ((a % b) + b) % b
}

impl<V: ToCss + std::ops::Mul<f32, Output = V> + TrySign + Clone + std::fmt::Debug> ToCss for MathFunction<V> {
  fn to_css<W>(&self, dest: &mut Printer<W>) -> Result<(), PrinterError>
  where
    W: std::fmt::Write,
  {
    serialize_math_function(self, dest)
  }
}

/// A mathematical expression used within the [`calc()`](https://www.w3.org/TR/css-values-4/#calc-func) function.
///
/// This type supports generic value types. Values such as [Length](super::length::Length), [Percentage](super::percentage::Percentage),
/// [Time](super::time::Time), and [Angle](super::angle::Angle) support `calc()` expressions.
#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(feature = "visitor", derive(Visit))]
#[cfg_attr(
  feature = "serde",
  derive(serde::Serialize, serde::Deserialize),
  serde(tag = "type", content = "value", rename_all = "kebab-case")
)]
#[cfg_attr(feature = "jsonschema", derive(schemars::JsonSchema))]
#[cfg_attr(feature = "into_owned", derive(static_self::IntoOwned))]
pub enum Calc<V> {
  /// A literal value.
  Value(Box<V>),
  /// A literal number.
  Number(CSSNumber),
  /// A sum of two calc expressions.
  #[cfg_attr(feature = "visitor", skip_type)]
  Sum(Box<Calc<V>>, Box<Calc<V>>),
  /// A product of a number and another calc expression.
  #[cfg_attr(feature = "visitor", skip_type)]
  Product(CSSNumber, Box<Calc<V>>),
  /// A product containing a number-valued expression that cannot be reduced
  /// until computed-value time.
  #[cfg_attr(feature = "visitor", skip_type)]
  ProductExpression(Box<Calc<V>>, Box<Calc<V>>),
  /// A quotient whose divisor is a number-valued expression that cannot be
  /// reduced until computed-value time.
  #[cfg_attr(feature = "visitor", skip_type)]
  QuotientExpression(Box<Calc<V>>, Box<Calc<V>>),
  /// A math function, such as `calc()`, `min()`, or `max()`.
  #[cfg_attr(feature = "visitor", skip_type)]
  Function(Box<MathFunction<V>>),
}

// Math-function dispatch is independent of V and otherwise gets inlined into every Calc<V>
// serializer. Keep common calc arithmetic typed and erase only this less-common dispatcher.
#[derive(Clone, Copy)]
enum MathSerializeKind {
  Calc,
  Min(usize),
  Max(usize),
  Clamp,
  Round(RoundingStrategy, usize),
  Rem,
  Mod,
  Abs,
  Sign,
  Hypot(usize),
  SiblingCount,
  SiblingIndex,
  Progress,
  Random(usize),
}

trait MathSerializeOps<W: std::fmt::Write> {
  fn kind(&self) -> MathSerializeKind;
  fn random_key(&self) -> &RandomKey;
  fn write_argument(&self, index: usize, dest: &mut Printer<W>) -> Result<(), PrinterError>;
  fn argument_needs_parentheses(&self, index: usize) -> bool;
}

impl<V, W> MathSerializeOps<W> for MathFunction<V>
where
  V: ToCss + std::ops::Mul<f32, Output = V> + TrySign + Clone + std::fmt::Debug,
  W: std::fmt::Write,
{
  fn kind(&self) -> MathSerializeKind {
    match self {
      MathFunction::SiblingCount => MathSerializeKind::SiblingCount,
      MathFunction::SiblingIndex => MathSerializeKind::SiblingIndex,
      MathFunction::Progress(_) => MathSerializeKind::Progress,
      MathFunction::Random(_, args) => MathSerializeKind::Random(args.len()),
      MathFunction::Calc(_) => MathSerializeKind::Calc,
      MathFunction::Min(values) => MathSerializeKind::Min(values.len()),
      MathFunction::Max(values) => MathSerializeKind::Max(values.len()),
      MathFunction::Clamp(..) => MathSerializeKind::Clamp,
      MathFunction::Round(strategy, _, step) => {
        let explicit_step = !matches!(step, Calc::Number(value) if *value == 1.0);
        MathSerializeKind::Round(*strategy, 1 + usize::from(explicit_step))
      }
      MathFunction::Rem(..) => MathSerializeKind::Rem,
      MathFunction::Mod(..) => MathSerializeKind::Mod,
      MathFunction::Abs(_) => MathSerializeKind::Abs,
      MathFunction::Sign(_) => MathSerializeKind::Sign,
      MathFunction::Hypot(values) => MathSerializeKind::Hypot(values.len()),
    }
  }

  fn random_key(&self) -> &RandomKey {
    match self {
      MathFunction::Random(key, _) => key,
      _ => unreachable!(),
    }
  }

  fn argument_needs_parentheses(&self, index: usize) -> bool {
    match self {
      MathFunction::Random(_, values) => matches!(values[index], Calc::Sum(..) | Calc::Product(..) | Calc::ProductExpression(..) | Calc::QuotientExpression(..)),
      _ => false,
    }
  }

  fn write_argument(&self, index: usize, dest: &mut Printer<W>) -> Result<(), PrinterError> {
    let value = match self {
      MathFunction::SiblingCount | MathFunction::SiblingIndex => unreachable!(),
      MathFunction::Progress(value) => return value.write_argument(index, dest),
      MathFunction::Calc(value) | MathFunction::Abs(value) | MathFunction::Sign(value) => match index {
        0 => value,
        _ => unreachable!(),
      },
      MathFunction::Min(values) | MathFunction::Max(values) | MathFunction::Hypot(values)
      | MathFunction::Random(_, values) => &values[index],
      MathFunction::Clamp(min, center, max) => match index {
        0 => min,
        1 => center,
        2 => max,
        _ => unreachable!(),
      },
      MathFunction::Round(_, value, step) | MathFunction::Rem(value, step) | MathFunction::Mod(value, step) => {
        match index {
          0 => value,
          1 => step,
          _ => unreachable!(),
        }
      }
    };
    value.to_css(dest)
  }
}

fn serialize_math_arguments<W: std::fmt::Write>(
  function: &dyn MathSerializeOps<W>,
  count: usize,
  dest: &mut Printer<W>,
) -> Result<(), PrinterError> {
  for index in 0..count {
    if index > 0 {
      dest.delim(',', false)?;
    }
    let group = function.argument_needs_parentheses(index);
    if group {
      dest.write_char('(')?;
    }
    function.write_argument(index, dest)?;
    if group {
      dest.write_char(')')?;
    }
  }
  Ok(())
}

// WASM prioritizes one shared body for download and code memory. Native builds instead let LLVM
// devirtualize this adapter back into direct calls, preserving the hot serialization path.
#[cfg_attr(target_arch = "wasm32", inline(never))]
#[cfg_attr(not(target_arch = "wasm32"), inline(always))]
fn serialize_math_function<W: std::fmt::Write>(
  function: &dyn MathSerializeOps<W>,
  dest: &mut Printer<W>,
) -> Result<(), PrinterError> {
  match function.kind() {
    MathSerializeKind::Calc => {
      dest.write_str("calc(")?;
      function.write_argument(0, dest)?;
      dest.write_char(')')
    }
    MathSerializeKind::Min(count) => {
      dest.write_str("min(")?;
      serialize_math_arguments(function, count, dest)?;
      dest.write_char(')')
    }
    MathSerializeKind::Max(count) => {
      dest.write_str("max(")?;
      serialize_math_arguments(function, count, dest)?;
      dest.write_char(')')
    }
    MathSerializeKind::Clamp => {
      if should_compile!(dest.targets.current, ClampFunction) {
        dest.write_str("max(")?;
        function.write_argument(0, dest)?;
        dest.delim(',', false)?;
        dest.write_str("min(")?;
        function.write_argument(1, dest)?;
        dest.delim(',', false)?;
        function.write_argument(2, dest)?;
        return dest.write_str("))");
      }

      dest.write_str("clamp(")?;
      serialize_math_arguments(function, 3, dest)?;
      dest.write_char(')')
    }
    MathSerializeKind::Round(strategy, count) => {
      dest.write_str("round(")?;
      if strategy != RoundingStrategy::default() {
        strategy.to_css(dest)?;
        dest.delim(',', false)?;
      }
      serialize_math_arguments(function, count, dest)?;
      dest.write_char(')')
    }
    MathSerializeKind::Rem => {
      dest.write_str("rem(")?;
      serialize_math_arguments(function, 2, dest)?;
      dest.write_char(')')
    }
    MathSerializeKind::Mod => {
      dest.write_str("mod(")?;
      serialize_math_arguments(function, 2, dest)?;
      dest.write_char(')')
    }
    MathSerializeKind::Abs => {
      dest.write_str("abs(")?;
      function.write_argument(0, dest)?;
      dest.write_char(')')
    }
    MathSerializeKind::SiblingCount => dest.write_str("sibling-count()"),
    MathSerializeKind::SiblingIndex => dest.write_str("sibling-index()"),
    MathSerializeKind::Progress => {
      dest.write_str("progress(")?;
      serialize_math_arguments(function, 3, dest)?;
      dest.write_char(')')
    }
    MathSerializeKind::Random(count) => {
      dest.write_str("random(")?;
      function.random_key().write(dest)?;
      serialize_math_arguments(function, count, dest)?;
      dest.write_char(')')
    }
    MathSerializeKind::Sign => {
      dest.write_str("sign(")?;
      function.write_argument(0, dest)?;
      dest.write_char(')')
    }
    MathSerializeKind::Hypot(count) => {
      dest.write_str("hypot(")?;
      serialize_math_arguments(function, count, dest)?;
      dest.write_char(')')
    }
  }
}

// Erase the callback type before recursive parsing so each value type produces one parser body,
// rather than one body per call-site closure.
type CalcIdentifierParser<'a, V> = dyn Fn(&str) -> Option<Calc<V>> + 'a;

// Most of the math-function dispatcher is independent of V, but making it part of Calc<V>'s
// parser creates a large copy for every value type. Keep Calc<V> as the public representation and
// store typed nodes in a small arena, while the shared dispatcher operates on node handles through
// this adapter.
type CalcParserNode = usize;

#[derive(Clone, Copy)]
enum CalcParserNodeKind {
  Value,
  Number(CSSNumber),
  Function,
  Other,
}

enum CalcParserFunction {
  Min(Vec<CalcParserNode>),
  Max(Vec<CalcParserNode>),
  Clamp(CalcParserNode, CalcParserNode, CalcParserNode),
  Round(RoundingStrategy, CalcParserNode, CalcParserNode),
  Rem(CalcParserNode, CalcParserNode),
  Mod(CalcParserNode, CalcParserNode),
  Abs(CalcParserNode),
  Sign(CalcParserNode),
  Hypot(Vec<CalcParserNode>),
  SiblingCount,
  SiblingIndex,
  Progress(Progress),
  Random(RandomKey, Vec<CalcParserNode>),
}

#[derive(Clone, Copy)]
enum CalcParserBinaryOp {
  Round(RoundingStrategy),
  Rem,
  Mod,
  Hypot,
  HypotSum,
}

#[derive(Clone, Copy)]
enum CalcParserMapOp {
  Abs,
  Square,
  Sqrt,
}

trait CalcParserOps<'i> {
  fn parse_sum<'t>(
    &mut self,
    input: &mut Parser<'i, 't>,
    preserve_math_functions: bool,
  ) -> Result<CalcParserNode, ParseError<'i, ParserError<'i>>>;
  fn number(&mut self, value: CSSNumber) -> CalcParserNode;
  fn node_kind(&self, node: CalcParserNode) -> CalcParserNodeKind;
  fn resolved_type(&self, node: CalcParserNode) -> Option<CalcResolvedType>;
  fn function(&mut self, function: CalcParserFunction) -> CalcParserNode;
  fn compare_values(&self, left: CalcParserNode, right: CalcParserNode) -> Option<Ordering>;
  fn apply_binary(
    &mut self,
    left: CalcParserNode,
    right: CalcParserNode,
    op: CalcParserBinaryOp,
  ) -> Option<CalcParserNode>;
  fn apply_map(&mut self, node: CalcParserNode, op: CalcParserMapOp) -> Option<CalcParserNode>;
  fn value_sign(&self, node: CalcParserNode) -> Option<CSSNumber>;
  fn clone_node(&mut self, node: CalcParserNode) -> CalcParserNode;
  fn parse_identifier_as_angle(&self, identifier: &str) -> Option<Calc<Angle>>;
  fn parse_identifier_as_number(&self, identifier: &str) -> Option<Calc<CSSNumber>>;
  fn from_angle(&mut self, angle: Angle) -> Option<CalcParserNode>;
}

struct TypedCalcParserOps<'a, V> {
  nodes: Vec<Option<Calc<V>>>,
  parse_ident: &'a CalcIdentifierParser<'a, V>,
}

impl<'a, V> TypedCalcParserOps<'a, V> {
  fn new(parse_ident: &'a CalcIdentifierParser<'a, V>) -> Self {
    Self {
      nodes: Vec::new(),
      parse_ident,
    }
  }

  fn insert(&mut self, value: Calc<V>) -> CalcParserNode {
    let node = self.nodes.len();
    self.nodes.push(Some(value));
    node
  }

  fn get(&self, node: CalcParserNode) -> &Calc<V> {
    self.nodes[node].as_ref().unwrap()
  }

  fn take(&mut self, node: CalcParserNode) -> Calc<V> {
    self.nodes[node].take().unwrap()
  }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum CalcResolvedType {
  Number,
  Dimension,
}

impl<V> Calc<V> {
  /// Returns whether this calculation resolves to the dimension represented by
  /// `V`, rather than to a plain `<number>`.
  ///
  /// `Calc<V>` can contain numbers because CSS products use numeric
  /// coefficients. That does not make a standalone number, or a function such
  /// as `sign()`, valid where a dimension is required.
  pub(crate) fn resolves_to_dimension(&self) -> bool {
    self.resolved_type() == Some(CalcResolvedType::Dimension)
  }

  #[cfg_attr(target_arch = "wasm32", inline(never))]
  fn resolved_type(&self) -> Option<CalcResolvedType> {
    match self {
      Calc::Value(_) => Some(CalcResolvedType::Dimension),
      Calc::Number(_) => Some(CalcResolvedType::Number),
      Calc::Sum(a, b) => (a.resolved_type() == b.resolved_type())
        .then(|| a.resolved_type())
        .flatten(),
      Calc::Product(_, value) => value.resolved_type(),
      Calc::ProductExpression(left, right) => match (left.resolved_type()?, right.resolved_type()?) {
        (CalcResolvedType::Number, CalcResolvedType::Number) => Some(CalcResolvedType::Number),
        (CalcResolvedType::Number, CalcResolvedType::Dimension)
        | (CalcResolvedType::Dimension, CalcResolvedType::Number) => Some(CalcResolvedType::Dimension),
        (CalcResolvedType::Dimension, CalcResolvedType::Dimension) => None,
      },
      Calc::QuotientExpression(value, divisor) => match (value.resolved_type()?, divisor.resolved_type()?) {
        (CalcResolvedType::Number, CalcResolvedType::Number)
        | (CalcResolvedType::Dimension, CalcResolvedType::Dimension) => Some(CalcResolvedType::Number),
        (CalcResolvedType::Dimension, CalcResolvedType::Number) => Some(CalcResolvedType::Dimension),
        (CalcResolvedType::Number, CalcResolvedType::Dimension) => None,
      },
      Calc::Function(function) => function.resolved_type(),
    }
  }

  /// Returns whether this calculation resolves to a plain `<number>` rather
  /// than to the dimension represented by `V`.
  ///
  /// This is useful for number-valued CSS properties that accept functions
  /// such as `sign()` whose argument may have a different dimension. The
  /// dimensional argument still needs to be retained until computed-value
  /// time, even though the result of the outer calculation is a number.
  pub fn resolves_to_number(&self) -> bool {
    self.resolved_type() == Some(CalcResolvedType::Number)
  }

  /// Returns whether this calculation still contains a `sign()` function that
  /// depends on computed context.
  pub fn contains_unresolved_sign(&self) -> bool {
    match self {
      Calc::Value(_) | Calc::Number(_) => false,
      Calc::Sum(left, right)
      | Calc::ProductExpression(left, right)
      | Calc::QuotientExpression(left, right) => {
        left.contains_unresolved_sign() || right.contains_unresolved_sign()
      }
      Calc::Product(_, value) => value.contains_unresolved_sign(),
      Calc::Function(function) => function.contains_unresolved_sign(),
    }
  }
}

impl<V> MathFunction<V> {
  #[cfg_attr(target_arch = "wasm32", inline(never))]
  fn resolved_type(&self) -> Option<CalcResolvedType> {
    match self {
      MathFunction::Calc(value) | MathFunction::Abs(value) => value.resolved_type(),
      MathFunction::Min(values)
      | MathFunction::Max(values)
      | MathFunction::Hypot(values)
      | MathFunction::Random(_, values) => common_resolved_type(values),
      MathFunction::Clamp(min, center, max) => common_resolved_type([min, center, max]),
      MathFunction::Round(_, value, step)
      | MathFunction::Rem(value, step)
      | MathFunction::Mod(value, step) => {
        common_resolved_type([value, step])
      }
      MathFunction::Sign(_)
      | MathFunction::SiblingCount
      | MathFunction::SiblingIndex
      | MathFunction::Progress(_) => Some(CalcResolvedType::Number),
    }
  }

  fn contains_unresolved_sign(&self) -> bool {
    match self {
      MathFunction::Sign(_)
      | MathFunction::SiblingCount
      | MathFunction::SiblingIndex
      | MathFunction::Progress(_)
      | MathFunction::Random(..) => true,
      MathFunction::Calc(value) | MathFunction::Abs(value) => value.contains_unresolved_sign(),
      MathFunction::Min(values) | MathFunction::Max(values) | MathFunction::Hypot(values) => {
        values.iter().any(Calc::contains_unresolved_sign)
      }
      MathFunction::Clamp(min, center, max) => {
        min.contains_unresolved_sign()
          || center.contains_unresolved_sign()
          || max.contains_unresolved_sign()
      }
      MathFunction::Round(_, value, step) | MathFunction::Rem(value, step) | MathFunction::Mod(value, step) => {
        value.contains_unresolved_sign() || step.contains_unresolved_sign()
      }
    }
  }
}

fn common_resolved_type<'a, V>(values: impl IntoIterator<Item = &'a Calc<V>>) -> Option<CalcResolvedType>
where
  V: 'a,
{
  let mut values = values.into_iter();
  let first = values.next()?.resolved_type()?;
  values
    .all(|value| value.resolved_type() == Some(first))
    .then_some(first)
}

impl<V: IsCompatible> IsCompatible for Calc<V> {
  fn is_compatible(&self, browsers: Browsers) -> bool {
    match self {
      Calc::Sum(a, b) => a.is_compatible(browsers) && b.is_compatible(browsers),
      Calc::Product(_, v) => v.is_compatible(browsers),
      Calc::ProductExpression(left, right) | Calc::QuotientExpression(left, right) => {
        left.is_compatible(browsers) && right.is_compatible(browsers)
      }
      Calc::Function(f) => f.is_compatible(browsers),
      Calc::Value(v) => v.is_compatible(browsers),
      Calc::Number(..) => true,
    }
  }
}

enum_property! {
  /// A mathematical constant.
  pub enum Constant {
    /// The base of the natural logarithm
    "e": E,
    /// The ratio of a circle’s circumference to its diameter
    "pi": Pi,
    /// infinity
    "infinity": Infinity,
    /// -infinity
    "-infinity": NegativeInfinity,
    /// Not a number.
    "nan": Nan,
  }
}

impl Into<f32> for Constant {
  fn into(self) -> f32 {
    use std::f32::consts;
    use Constant::*;
    match self {
      E => consts::E,
      Pi => consts::PI,
      Infinity => f32::INFINITY,
      NegativeInfinity => -f32::INFINITY,
      Nan => f32::NAN,
    }
  }
}

impl<
    'a,
    'i,
    V: Parse<'i>
      + std::ops::Mul<f32, Output = V>
      + AddInternal
      + TryOp
      + TryMap
      + TrySign
      + std::cmp::PartialOrd<V>
      + Into<Calc<V>>
      + TryFrom<Calc<V>>
      + TryFrom<Angle>
      + TryInto<Angle>
      + Clone
      + std::fmt::Debug,
  > CalcParserOps<'i> for TypedCalcParserOps<'a, V>
{
  fn parse_sum<'t>(
    &mut self,
    input: &mut Parser<'i, 't>,
    preserve_math_functions: bool,
  ) -> Result<CalcParserNode, ParseError<'i, ParserError<'i>>> {
    let value = Calc::parse_sum(input, self.parse_ident, preserve_math_functions)?;
    Ok(self.insert(value))
  }

  fn number(&mut self, value: CSSNumber) -> CalcParserNode {
    self.insert(Calc::Number(value))
  }

  fn node_kind(&self, node: CalcParserNode) -> CalcParserNodeKind {
    match self.get(node) {
      Calc::Value(_) => CalcParserNodeKind::Value,
      Calc::Number(value) => CalcParserNodeKind::Number(*value),
      Calc::Function(_) => CalcParserNodeKind::Function,
      _ => CalcParserNodeKind::Other,
    }
  }

  fn resolved_type(&self, node: CalcParserNode) -> Option<CalcResolvedType> {
    self.get(node).resolved_type()
  }

  fn function(&mut self, function: CalcParserFunction) -> CalcParserNode {
    let function = match function {
      CalcParserFunction::Min(values) => {
        MathFunction::Min(values.into_iter().map(|value| self.take(value)).collect())
      }
      CalcParserFunction::Max(values) => {
        MathFunction::Max(values.into_iter().map(|value| self.take(value)).collect())
      }
      CalcParserFunction::Clamp(min, center, max) => {
        MathFunction::Clamp(self.take(min), self.take(center), self.take(max))
      }
      CalcParserFunction::Round(strategy, value, step) => {
        MathFunction::Round(strategy, self.take(value), self.take(step))
      }
      CalcParserFunction::Rem(value, step) => MathFunction::Rem(self.take(value), self.take(step)),
      CalcParserFunction::Mod(value, step) => MathFunction::Mod(self.take(value), self.take(step)),
      CalcParserFunction::Abs(value) => MathFunction::Abs(self.take(value)),
      CalcParserFunction::SiblingCount => MathFunction::SiblingCount,
      CalcParserFunction::SiblingIndex => MathFunction::SiblingIndex,
      CalcParserFunction::Progress(value) => MathFunction::Progress(value),
      CalcParserFunction::Random(key, args) => {
        MathFunction::Random(key, args.into_iter().map(|arg| self.take(arg)).collect())
      }
      CalcParserFunction::Sign(value) => MathFunction::Sign(self.take(value)),
      CalcParserFunction::Hypot(values) => {
        MathFunction::Hypot(values.into_iter().map(|value| self.take(value)).collect())
      }
    };
    self.insert(Calc::Function(Box::new(function)))
  }

  fn compare_values(&self, left: CalcParserNode, right: CalcParserNode) -> Option<Ordering> {
    match (self.get(left), self.get(right)) {
      (Calc::Value(left), Calc::Value(right)) => left.partial_cmp(right),
      _ => None,
    }
  }

  fn apply_binary(
    &mut self,
    left: CalcParserNode,
    right: CalcParserNode,
    op: CalcParserBinaryOp,
  ) -> Option<CalcParserNode> {
    let value = match op {
      CalcParserBinaryOp::Round(strategy) => {
        Calc::apply_op(self.get(left), self.get(right), |a, b| round(a, b, strategy))
      }
      CalcParserBinaryOp::Rem => Calc::apply_op(self.get(left), self.get(right), std::ops::Rem::rem),
      CalcParserBinaryOp::Mod => Calc::apply_op(self.get(left), self.get(right), modulo),
      CalcParserBinaryOp::Hypot => Calc::apply_op(self.get(left), self.get(right), f32::hypot),
      CalcParserBinaryOp::HypotSum => Calc::apply_op(self.get(left), self.get(right), |a, b| a + b.powi(2)),
    }?;
    Some(self.insert(value))
  }

  fn apply_map(&mut self, node: CalcParserNode, op: CalcParserMapOp) -> Option<CalcParserNode> {
    let value = match op {
      CalcParserMapOp::Abs => Calc::apply_map(self.get(node), f32::abs),
      CalcParserMapOp::Square => Calc::apply_map(self.get(node), |value| value.powi(2)),
      CalcParserMapOp::Sqrt => Calc::apply_map(self.get(node), f32::sqrt),
    }?;
    Some(self.insert(value))
  }

  fn value_sign(&self, node: CalcParserNode) -> Option<CSSNumber> {
    match self.get(node) {
      Calc::Value(value) => value.try_map(|value| value.sign()).and_then(|value| value.try_sign()),
      _ => None,
    }
  }

  fn clone_node(&mut self, node: CalcParserNode) -> CalcParserNode {
    self.insert(self.get(node).clone())
  }

  fn parse_identifier_as_angle(&self, identifier: &str) -> Option<Calc<Angle>> {
    (self.parse_ident)(identifier).and_then(|value| match value {
      Calc::Number(value) => Some(Calc::Number(value)),
      Calc::Value(value) => (*value).try_into().ok().map(|value| Calc::Value(Box::new(value))),
      _ => None,
    })
  }

  fn parse_identifier_as_number(&self, identifier: &str) -> Option<Calc<CSSNumber>> {
    (self.parse_ident)(identifier).and_then(|value| match value {
      Calc::Number(value) => Some(Calc::Number(value)),
      _ => None,
    })
  }

  fn from_angle(&mut self, angle: Angle) -> Option<CalcParserNode> {
    V::try_from(angle)
      .ok()
      .map(|value| self.insert(Calc::Value(Box::new(value))))
  }
}

impl<
    'i,
    V: Parse<'i>
      + std::ops::Mul<f32, Output = V>
      + AddInternal
      + TryOp
      + TryMap
      + TrySign
      + std::cmp::PartialOrd<V>
      + Into<Calc<V>>
      + TryFrom<Calc<V>>
      + TryFrom<Angle>
      + TryInto<Angle>
      + Clone
      + std::fmt::Debug,
  > Parse<'i> for Calc<V>
{
  fn parse<'t>(input: &mut Parser<'i, 't>) -> Result<Self, ParseError<'i, ParserError<'i>>> {
    Self::parse_with(input, |_| None)
  }
}

impl<
    'i,
    V: Parse<'i>
      + std::ops::Mul<f32, Output = V>
      + AddInternal
      + TryOp
      + TryMap
      + TrySign
      + std::cmp::PartialOrd<V>
      + Into<Calc<V>>
      + TryFrom<Calc<V>>
      + TryFrom<Angle>
      + TryInto<Angle>
      + Clone
      + std::fmt::Debug,
  > Calc<V>
{
  /// Parses a calculation while retaining the authored shape of math
  /// functions other than `calc()`.
  ///
  /// CSSOM serializers for some descriptor contexts preserve functions such
  /// as `min()`, `max()`, and `round()` even when their result is statically
  /// known. Arithmetic inside `calc()` is still simplified.
  pub fn parse_preserving_math_functions<'t>(
    input: &mut Parser<'i, 't>,
  ) -> Result<Self, ParseError<'i, ParserError<'i>>> {
    Self::parse_with_options(input, &|_| None, true)
  }

  pub(crate) fn parse_with<'t, Parse: Fn(&str) -> Option<Calc<V>>>(
    input: &mut Parser<'i, 't>,
    parse_ident: Parse,
  ) -> Result<Self, ParseError<'i, ParserError<'i>>> {
    Self::parse_with_options(input, &parse_ident, false)
  }

  pub(crate) fn parse_sum_with<'t, Parse: Fn(&str) -> Option<Calc<V>>>(
    input: &mut Parser<'i, 't>,
    parse_ident: Parse,
  ) -> Result<Self, ParseError<'i, ParserError<'i>>> {
    Self::parse_sum(input, &parse_ident, false)
  }

  fn parse_with_options<'t>(
    input: &mut Parser<'i, 't>,
    parse_ident: &CalcIdentifierParser<'_, V>,
    preserve_math_functions: bool,
  ) -> Result<Self, ParseError<'i, ParserError<'i>>> {
    let location = input.current_source_location();
    let function = input.expect_function()?.clone();
    // calc() is overwhelmingly the most common math function. Keep its small dispatch path
    // monomorphized so ordinary calculations do not pay for the arena and dynamic adapter.
    if function.eq_ignore_ascii_case("calc") {
      let value = input.parse_nested_block(|input| Calc::parse_sum(input, parse_ident, preserve_math_functions))?;
      return Ok(match value {
        Calc::Value(_) | Calc::Number(_) => value,
        _ => Calc::Function(Box::new(MathFunction::Calc(value))),
      });
    }

    let mut ops = TypedCalcParserOps::new(parse_ident);
    let root = parse_calc_function(input, function, location, &mut ops, preserve_math_functions)?;
    Ok(ops.take(root))
  }

  fn parse_sum<'t>(
    input: &mut Parser<'i, 't>,
    parse_ident: &CalcIdentifierParser<'_, V>,
    preserve_math_functions: bool,
  ) -> Result<Self, ParseError<'i, ParserError<'i>>> {
    let mut cur: Calc<V> = Calc::parse_product(input, parse_ident, preserve_math_functions)?;
    loop {
      let start = input.state();
      match input.next_including_whitespace() {
        Ok(&Token::WhiteSpace(_)) => {
          if input.is_exhausted() {
            break; // allow trailing whitespace
          }
          match *input.next()? {
            Token::Delim('+') => {
              let next = Calc::parse_product(input, parse_ident, preserve_math_functions)?;
              cur = if preserve_math_functions
                && matches!(&cur, Calc::Function(_))
                && !matches!(&next, Calc::Function(_))
              {
                next.add(cur)
              } else {
                cur.add(next)
              }
              .map_err(|_| input.new_custom_error(ParserError::InvalidValue))?;
            }
            Token::Delim('-') => {
              let mut rhs = Calc::parse_product(input, parse_ident, preserve_math_functions)?;
              rhs = rhs * -1.0;
              cur = if preserve_math_functions
                && matches!(&cur, Calc::Function(_))
                && !matches!(&rhs, Calc::Function(_))
              {
                rhs.add(cur)
              } else {
                cur.add(rhs)
              }
              .map_err(|_| input.new_custom_error(ParserError::InvalidValue))?;
            }
            ref t => {
              let t = t.clone();
              return Err(input.new_unexpected_token_error(t));
            }
          }
        }
        _ => {
          input.reset(&start);
          break;
        }
      }
    }
    Ok(cur)
  }

  fn parse_product<'t>(
    input: &mut Parser<'i, 't>,
    parse_ident: &CalcIdentifierParser<'_, V>,
    preserve_math_functions: bool,
  ) -> Result<Self, ParseError<'i, ParserError<'i>>> {
    let mut node = Calc::parse_value(input, parse_ident, preserve_math_functions)?;
    loop {
      let start = input.state();
      match input.next() {
        Ok(&Token::Delim('*')) => {
          // At least one of the operands must be a number.
          let rhs = Self::parse_value(input, parse_ident, preserve_math_functions)?;
          if let Calc::Number(val) = rhs {
            node = node * val;
          } else if let Calc::Number(val) = node {
            node = rhs;
            node = node * val;
          } else if node.resolves_to_number() || rhs.resolves_to_number() {
            if node.resolves_to_dimension() && rhs.resolves_to_dimension() {
              return Err(input.new_unexpected_token_error(Token::Delim('*')));
            }
            node = Calc::multiply_expression(node, rhs);
          } else {
            return Err(input.new_unexpected_token_error(Token::Delim('*')));
          }
        }
        Ok(&Token::Delim('/')) => {
          let rhs = Self::parse_value(input, parse_ident, preserve_math_functions)?;
          if let Calc::Number(val) = rhs {
            let mut multiplier = 1.0 / val;
            if !multiplier.is_finite() {
              if let Calc::Value(value) = &node {
                if let Some(basis) = value.try_map(|value| {
                  multiplier *= value;
                  1.0
                }) {
                  node = Calc::Product(multiplier, Box::new(Calc::Value(Box::new(basis))));
                  continue;
                }
              }
            }
            node = node * multiplier;
            continue;
          }
          if rhs.resolves_to_number() {
            node = Calc::QuotientExpression(Box::new(node), Box::new(rhs));
            continue;
          }
          return Err(input.new_custom_error(ParserError::InvalidValue));
        }
        _ => {
          input.reset(&start);
          break;
        }
      }
    }
    Ok(node)
  }

  fn multiply_expression(left: Calc<V>, right: Calc<V>) -> Calc<V> {
    match right {
      Calc::QuotientExpression(numerator, divisor)
        if matches!(&*numerator, Calc::Number(value) if *value == 1.0) =>
      {
        Calc::QuotientExpression(Box::new(left), divisor)
      }
      right => Calc::ProductExpression(Box::new(left), Box::new(right)),
    }
  }

  fn parse_value<'t>(
    input: &mut Parser<'i, 't>,
    parse_ident: &CalcIdentifierParser<'_, V>,
    preserve_math_functions: bool,
  ) -> Result<Self, ParseError<'i, ParserError<'i>>> {
    // Parse nested calc() and other math functions.
    let nested = if preserve_math_functions {
      input.try_parse(Self::parse_preserving_math_functions)
    } else {
      input.try_parse(Self::parse)
    };
    if let Ok(calc) = nested {
      match calc {
        Calc::Function(f) => {
          return Ok(match *f {
            MathFunction::Calc(c) => c,
            _ => Calc::Function(f),
          })
        }
        c => return Ok(c),
      }
    }

    if input.try_parse(|input| input.expect_parenthesis_block()).is_ok() {
      return input.parse_nested_block(|input| Calc::parse_sum(input, parse_ident, preserve_math_functions));
    }

    if let Ok(num) = input.try_parse(|input| input.expect_number()) {
      return Ok(Calc::Number(num));
    }

    if let Ok(constant) = input.try_parse(Constant::parse) {
      return Ok(Calc::Number(constant.into()));
    }

    let identifier_start = input.state();
    if let Ok(ident) = input.try_parse(|input| input.expect_ident_cloned()) {
      if let Some(v) = parse_ident(ident.as_ref()) {
        return Ok(v);
      }
      input.reset(&identifier_start);
    }

    let value = input.try_parse(V::parse)?;
    Ok(value.into())
  }

  fn apply_op<'t, O: FnOnce(f32, f32) -> f32>(a: &Calc<V>, b: &Calc<V>, op: O) -> Option<Self> {
    match (a, b) {
      (Calc::Value(a), Calc::Value(b)) => {
        if let Some(v) = a.try_op(&**b, op) {
          return Some(Calc::Value(Box::new(v)));
        }
      }
      (Calc::Number(a), Calc::Number(b)) => return Some(Calc::Number(op(*a, *b))),
      _ => {}
    }

    None
  }

  fn apply_map<'t, O: FnOnce(f32) -> f32>(v: &Calc<V>, op: O) -> Option<Self> {
    match v {
      Calc::Number(n) => return Some(Calc::Number(op(*n))),
      Calc::Value(v) => {
        if let Some(v) = v.try_map(op) {
          return Some(Calc::Value(Box::new(v)));
        }
      }
      _ => {}
    }

    None
  }

  fn parse_static_cross_dimension_sign<'t>(
    input: &mut Parser<'i, 't>,
  ) -> Result<CSSNumber, ParseError<'i, ParserError<'i>>> {
    let location = input.current_source_location();
    let token = input.next()?.clone();
    input.expect_exhausted()?;
    let Token::Dimension { value, unit, .. } = token else {
      return Err(location.new_unexpected_token_error(token));
    };
    if ![
      "px", "cm", "mm", "q", "in", "pt", "pc", "deg", "grad", "rad", "turn", "s", "ms",
    ]
    .iter()
    .any(|candidate| unit.eq_ignore_ascii_case(candidate))
    {
      return Err(location.new_unexpected_token_error(Token::Ident(unit)));
    }
    Ok(value.sign())
  }

  fn parse_atan2_args<'t>(
    input: &mut Parser<'i, 't>,
    parse_ident: &CalcIdentifierParser<'_, V>,
  ) -> Result<Angle, ParseError<'i, ParserError<'i>>> {
    let a = Calc::<V>::parse_sum(input, parse_ident, false)?;
    input.expect_comma()?;
    let b = Calc::<V>::parse_sum(input, parse_ident, false)?;

    match (&a, &b) {
      (Calc::Value(a), Calc::Value(b)) => {
        if let Some(v) = a.try_op_to(&**b, |a, b| Angle::Rad(a.atan2(b))) {
          return Ok(v);
        }
      }
      (Calc::Number(a), Calc::Number(b)) => return Ok(Angle::Rad(a.atan2(*b))),
      _ => {}
    }

    // We don't have a way to represent arguments that aren't angles, so just error.
    // This will fall back to an unparsed property, leaving the atan2() function intact.
    Err(input.new_custom_error(ParserError::InvalidValue))
  }
}

fn parse_calc_function<'i, 't>(
  input: &mut Parser<'i, 't>,
  function: CowRcStr<'i>,
  location: SourceLocation,
  ops: &mut dyn CalcParserOps<'i>,
  preserve_math_functions: bool,
) -> Result<CalcParserNode, ParseError<'i, ParserError<'i>>> {
  match_ignore_ascii_case! { &function,
    "min" => {
      let args = input.parse_nested_block(|input| {
        input.parse_comma_separated(|input| ops.parse_sum(input, preserve_math_functions))
      })?;
      if preserve_math_functions {
        return Ok(ops.function(CalcParserFunction::Min(args)))
      }
      let mut reduced = reduce_calc_parser_args(ops, args, Ordering::Less);
      if reduced.len() == 1 {
        return Ok(reduced.remove(0))
      }
      Ok(ops.function(CalcParserFunction::Min(reduced)))
    },
    "max" => {
      let args = input.parse_nested_block(|input| {
        input.parse_comma_separated(|input| ops.parse_sum(input, preserve_math_functions))
      })?;
      if preserve_math_functions {
        return Ok(ops.function(CalcParserFunction::Max(args)))
      }
      let mut reduced = reduce_calc_parser_args(ops, args, Ordering::Greater);
      if reduced.len() == 1 {
        return Ok(reduced.remove(0))
      }
      Ok(ops.function(CalcParserFunction::Max(reduced)))
    },
    "clamp" => {
      let (mut min, mut center, mut max) = input.parse_nested_block(|input| {
        let min = Some(ops.parse_sum(input, preserve_math_functions)?);
        input.expect_comma()?;
        let center = ops.parse_sum(input, preserve_math_functions)?;
        input.expect_comma()?;
        let max = Some(ops.parse_sum(input, preserve_math_functions)?);
        Ok((min, center, max))
      })?;

      if preserve_math_functions {
        return Ok(ops.function(CalcParserFunction::Clamp(
          min.take().unwrap(),
          center,
          max.take().unwrap(),
        )))
      }

      // According to the spec, the minimum wins over the maximum if they are in the wrong order.
      let comparison = max.and_then(|max| compare_calc_parser_nodes(ops, center, max));
      match comparison {
        Some(Ordering::Greater) => center = max.take().unwrap(),
        Some(_) => max = None,
        None => {}
      }

      if comparison.is_some() {
        let comparison = min.and_then(|min| compare_calc_parser_nodes(ops, center, min));
        match comparison {
          Some(Ordering::Less) => center = min.take().unwrap(),
          Some(_) => min = None,
          None => {}
        }
      }

      match (min, max) {
        (None, None) => Ok(center),
        (Some(min), None) => Ok(ops.function(CalcParserFunction::Max(vec![min, center]))),
        (None, Some(max)) => Ok(ops.function(CalcParserFunction::Min(vec![center, max]))),
        (Some(min), Some(max)) => Ok(ops.function(CalcParserFunction::Clamp(min, center, max))),
      }
    },
    "round" => input.parse_nested_block(|input| {
      let strategy = if let Ok(strategy) = input.try_parse(RoundingStrategy::parse) {
        input.expect_comma()?;
        strategy
      } else {
        RoundingStrategy::default()
      };
      parse_calc_binary_function(
        input,
        ops,
        CalcParserBinaryOp::Round(strategy),
        preserve_math_functions,
      )
    }),
    "rem" => input.parse_nested_block(|input| {
      parse_calc_binary_function(input, ops, CalcParserBinaryOp::Rem, preserve_math_functions)
    }),
    "mod" => input.parse_nested_block(|input| {
      parse_calc_binary_function(input, ops, CalcParserBinaryOp::Mod, preserve_math_functions)
    }),
    "sin" => parse_calc_trig(input, ops, f32::sin, false),
    "cos" => parse_calc_trig(input, ops, f32::cos, false),
    "tan" => parse_calc_trig(input, ops, f32::tan, false),
    "asin" => parse_calc_trig(input, ops, f32::asin, true),
    "acos" => parse_calc_trig(input, ops, f32::acos, true),
    "atan" => parse_calc_trig(input, ops, f32::atan, true),
    "atan2" => input.parse_nested_block(|input| {
      let angle = parse_calc_atan2(input, ops)?;
      ops.from_angle(angle).ok_or_else(|| input.new_custom_error(ParserError::InvalidValue))
    }),
    "pow" => input.parse_nested_block(|input| {
      let left = parse_calc_numeric(input, ops)?;
      input.expect_comma()?;
      let right = parse_calc_numeric(input, ops)?;
      Ok(ops.number(left.powf(right)))
    }),
    "log" => input.parse_nested_block(|input| {
      let value = parse_calc_numeric(input, ops)?;
      let result = if input.try_parse(|input| input.expect_comma()).is_ok() {
        value.log(parse_calc_numeric(input, ops)?)
      } else {
        value.ln()
      };
      Ok(ops.number(result))
    }),
    "sqrt" => parse_calc_numeric_function(input, ops, f32::sqrt),
    "exp" => parse_calc_numeric_function(input, ops, f32::exp),
    "hypot" => input.parse_nested_block(|input| {
      let args = input.parse_comma_separated(|input| ops.parse_sum(input, preserve_math_functions))?;
      if preserve_math_functions {
        return Ok(ops.function(CalcParserFunction::Hypot(args)))
      }
      parse_calc_hypot(ops, &args)
        .map_or_else(|| Ok(ops.function(CalcParserFunction::Hypot(args))), Ok)
    }),
    "abs" => input.parse_nested_block(|input| {
      let value = ops.parse_sum(input, preserve_math_functions)?;
      if preserve_math_functions {
        return Ok(ops.function(CalcParserFunction::Abs(value)))
      }
      Ok(ops.apply_map(value, CalcParserMapOp::Abs)
        .unwrap_or_else(|| ops.function(CalcParserFunction::Abs(value))))
    }),
    "sibling-count" | "sibling-index" => input.parse_nested_block(|input| {
      input.expect_exhausted()?;
      Ok(ops.function(if function.eq_ignore_ascii_case("sibling-count") {
        CalcParserFunction::SiblingCount
      } else { CalcParserFunction::SiblingIndex }))
    }),
    "progress" => input.parse_nested_block(|input| {
      let (value, resolved) = Progress::parse(input)?;
      Ok(match resolved {
        Some(number) if !preserve_math_functions => ops.number(number),
        _ => ops.function(CalcParserFunction::Progress(value)),
      })
    }),
    "random" => input.parse_nested_block(|input| {
      let key = input.try_parse(RandomKey::parse).unwrap_or_else(|_| RandomKey::auto());
      let args = input.parse_comma_separated(|input| ops.parse_sum(input, preserve_math_functions))?;
      if !(2..=3).contains(&args.len()) {
        return Err(input.new_custom_error(ParserError::InvalidValue));
      }
      let dimension = ops.resolved_type(args[0]);
      if dimension.is_none() || args.iter().any(|arg| ops.resolved_type(*arg) != dimension) {
        return Err(input.new_custom_error(ParserError::InvalidValue));
      }
      Ok(ops.function(CalcParserFunction::Random(key, args)))
    }),
    "sign" => input.parse_nested_block(|input| {
      let start = input.state();
      let value = match ops.parse_sum(input, preserve_math_functions) {
        Ok(value) => value,
        Err(error) => {
          input.reset(&start);
          if let Ok(sign) = Calc::<CSSNumber>::parse_static_cross_dimension_sign(input) {
            return Ok(ops.number(sign));
          }
          return Err(error)
        }
      };
      if preserve_math_functions {
        return Ok(ops.function(CalcParserFunction::Sign(value)))
      }
      match ops.node_kind(value) {
        CalcParserNodeKind::Number(number) => return Ok(ops.number(number.sign())),
        CalcParserNodeKind::Value => {
          // First map so percentages are ignored. Their sign depends on their computed value.
          if let Some(sign) = ops.value_sign(value) {
            return Ok(ops.number(sign))
          }
        }
        _ => {}
      }
      Ok(ops.function(CalcParserFunction::Sign(value)))
    }),
    _ => Err(location.new_unexpected_token_error(Token::Ident(function.clone())))
  }
}

fn compare_calc_parser_nodes<'i>(
  ops: &dyn CalcParserOps<'i>,
  left: CalcParserNode,
  right: CalcParserNode,
) -> Option<Ordering> {
  match (ops.node_kind(left), ops.node_kind(right)) {
    (CalcParserNodeKind::Value, CalcParserNodeKind::Value) => ops.compare_values(left, right),
    (CalcParserNodeKind::Number(left), CalcParserNodeKind::Number(right)) => left.partial_cmp(&right),
    _ => None,
  }
}

fn reduce_calc_parser_args<'i>(
  ops: &dyn CalcParserOps<'i>,
  args: Vec<CalcParserNode>,
  comparison: Ordering,
) -> Vec<CalcParserNode> {
  // Combine compatible values in min() and max(), e.g. min(1px, 1em, 2px, 3in)
  // becomes min(1px, 1em). Plain numbers are reduced the same way.
  let mut reduced = Vec::new();
  for argument in args {
    let mut found = None;
    for (index, candidate) in reduced.iter().copied().enumerate() {
      if let Some(ordering) = compare_calc_parser_nodes(ops, argument, candidate) {
        found = Some((index, ordering == comparison));
        break;
      }
    }
    match found {
      Some((index, true)) => reduced[index] = argument,
      Some((_, false)) => {}
      None => reduced.push(argument),
    }
  }
  reduced
}

fn parse_calc_binary_function<'i, 't>(
  input: &mut Parser<'i, 't>,
  ops: &mut dyn CalcParserOps<'i>,
  operation: CalcParserBinaryOp,
  preserve_math_functions: bool,
) -> Result<CalcParserNode, ParseError<'i, ParserError<'i>>> {
  let left = ops.parse_sum(input, preserve_math_functions)?;
  let left_type = ops.resolved_type(left);
  let right = if matches!(operation, CalcParserBinaryOp::Round(_)) && input.is_exhausted() {
    ops.number(1.0)
  } else {
    input.expect_comma()?;
    ops.parse_sum(input, preserve_math_functions)?
  };
  if left_type.is_none() || left_type != ops.resolved_type(right) {
    return Err(input.new_custom_error(ParserError::InvalidValue));
  }

  let fallback = || match operation {
    CalcParserBinaryOp::Round(strategy) => CalcParserFunction::Round(strategy, left, right),
    CalcParserBinaryOp::Rem => CalcParserFunction::Rem(left, right),
    CalcParserBinaryOp::Mod => CalcParserFunction::Mod(left, right),
    _ => unreachable!(),
  };
  if preserve_math_functions {
    return Ok(ops.function(fallback()));
  }
  Ok(
    ops
      .apply_binary(left, right, operation)
      .unwrap_or_else(|| ops.function(fallback())),
  )
}

fn parse_calc_trig<'i, 't>(
  input: &mut Parser<'i, 't>,
  ops: &mut dyn CalcParserOps<'i>,
  function: fn(f32) -> f32,
  to_angle: bool,
) -> Result<CalcParserNode, ParseError<'i, ParserError<'i>>> {
  input.parse_nested_block(|input| {
    let value: Calc<Angle> = Calc::parse_sum_with(input, |identifier| ops.parse_identifier_as_angle(identifier))?;
    let radians = match value {
      Calc::Value(angle) if !to_angle => function(angle.to_radians()),
      Calc::Number(value) => function(value),
      _ => return Err(input.new_custom_error(ParserError::InvalidValue)),
    };
    if to_angle && !radians.is_nan() {
      ops.from_angle(Angle::Rad(radians))
        .ok_or_else(|| input.new_custom_error(ParserError::InvalidValue))
    } else {
      Ok(ops.number(radians))
    }
  })
}

fn parse_calc_numeric<'i, 't>(
  input: &mut Parser<'i, 't>,
  ops: &dyn CalcParserOps<'i>,
) -> Result<CSSNumber, ParseError<'i, ParserError<'i>>> {
  let value: Calc<CSSNumber> =
    Calc::parse_sum_with(input, |identifier| ops.parse_identifier_as_number(identifier))?;
  match value {
    Calc::Number(value) => Ok(value),
    Calc::Value(value) => Ok(*value),
    _ => Err(input.new_custom_error(ParserError::InvalidValue)),
  }
}

fn parse_calc_numeric_function<'i, 't>(
  input: &mut Parser<'i, 't>,
  ops: &mut dyn CalcParserOps<'i>,
  function: fn(f32) -> f32,
) -> Result<CalcParserNode, ParseError<'i, ParserError<'i>>> {
  input.parse_nested_block(|input| {
    let value = parse_calc_numeric(input, ops)?;
    Ok(ops.number(function(value)))
  })
}

fn parse_calc_atan2<'i, 't>(
  input: &mut Parser<'i, 't>,
  ops: &dyn CalcParserOps<'i>,
) -> Result<Angle, ParseError<'i, ParserError<'i>>> {
  // atan2 accepts any number, dimension, or percentage pair of the same type, including types
  // that the outer V does not normally support. Try each concrete type before plain numbers.
  if let Ok(value) = input.try_parse(|input| Calc::<Length>::parse_atan2_args(input, &|_| None)) {
    return Ok(value);
  }
  if let Ok(value) = input.try_parse(|input| Calc::<Percentage>::parse_atan2_args(input, &|_| None)) {
    return Ok(value);
  }
  if let Ok(value) = input.try_parse(|input| Calc::<Angle>::parse_atan2_args(input, &|_| None)) {
    return Ok(value);
  }
  if let Ok(value) = input.try_parse(|input| Calc::<Time>::parse_atan2_args(input, &|_| None)) {
    return Ok(value);
  }
  Calc::<CSSNumber>::parse_atan2_args(input, &|identifier| ops.parse_identifier_as_number(identifier))
}

fn parse_calc_hypot<'i>(ops: &mut dyn CalcParserOps<'i>, args: &[CalcParserNode]) -> Option<CalcParserNode> {
  if args.len() == 1 {
    return Some(ops.clone_node(args[0]));
  }
  if args.len() == 2 {
    return ops.apply_binary(args[0], args[1], CalcParserBinaryOp::Hypot);
  }
  let mut args = args.iter().copied();
  let first = ops.apply_map(args.next()?, CalcParserMapOp::Square)?;
  let sum = args.try_fold(first, |sum, argument| {
    ops.apply_binary(sum, argument, CalcParserBinaryOp::HypotSum)
  })?;
  ops.apply_map(sum, CalcParserMapOp::Sqrt)
}

impl<V: std::ops::Mul<f32, Output = V>> std::ops::Mul<f32> for Calc<V> {
  type Output = Self;

  fn mul(self, other: f32) -> Self {
    if other == 1.0 {
      return self;
    }

    // Preserve symbolic non-finite coefficients. Multiplying them into a
    // dimension value would turn `infinity`/`NaN` into an implementation-limit
    // float and make CSSOM serialization observably incorrect.
    if !other.is_finite() && !matches!(self, Calc::Number(_)) {
      return Calc::Product(other, Box::new(self));
    }

    match self {
      Calc::Value(v) => Calc::Value(Box::new(*v * other)),
      Calc::Number(n) => Calc::Number(n * other),
      Calc::Sum(a, b) => Calc::Sum(Box::new(*a * other), Box::new(*b * other)),
      Calc::Product(num, calc) => {
        let num = num * other;
        if num == 1.0 {
          return *calc;
        }
        Calc::Product(num, calc)
      }
      Calc::ProductExpression(..) | Calc::QuotientExpression(..) => Calc::Product(other, Box::new(self)),
      Calc::Function(f) => match *f {
        MathFunction::Calc(c) => Calc::Function(Box::new(MathFunction::Calc(c * other))),
        _ => Calc::Product(other, Box::new(Calc::Function(f))),
      },
    }
  }
}

impl<V: AddInternal + std::convert::Into<Calc<V>> + std::convert::TryFrom<Calc<V>> + std::fmt::Debug> Calc<V> {
  pub(crate) fn add(self, other: Calc<V>) -> Result<Calc<V>, <V as TryFrom<Calc<V>>>::Error> {
    Ok(match (self, other) {
      (Calc::Value(a), Calc::Value(b)) => (a.add(*b)).into(),
      (Calc::Number(a), Calc::Number(b)) => Calc::Number(a + b),
      (Calc::Sum(a, b), Calc::Number(c)) => {
        if let Calc::Number(a) = *a {
          Calc::Sum(Box::new(Calc::Number(a + c)), b)
        } else if let Calc::Number(b) = *b {
          Calc::Sum(a, Box::new(Calc::Number(b + c)))
        } else {
          Calc::Sum(Box::new(Calc::Sum(a, b)), Box::new(Calc::Number(c)))
        }
      }
      (Calc::Number(a), Calc::Sum(b, c)) => {
        if let Calc::Number(b) = *b {
          Calc::Sum(Box::new(Calc::Number(a + b)), c)
        } else if let Calc::Number(c) = *c {
          Calc::Sum(Box::new(Calc::Number(a + c)), b)
        } else {
          Calc::Sum(Box::new(Calc::Number(a)), Box::new(Calc::Sum(b, c)))
        }
      }
      (a @ Calc::Number(_), b) => Calc::Sum(Box::new(a), Box::new(b)),
      (a, b @ Calc::Number(_)) => Calc::Sum(Box::new(b), Box::new(a)),
      (a @ Calc::Product(..), b)
      | (a, b @ Calc::Product(..))
      | (a @ Calc::ProductExpression(..), b)
      | (a, b @ Calc::ProductExpression(..))
      | (a @ Calc::QuotientExpression(..), b)
      | (a, b @ Calc::QuotientExpression(..)) => Calc::Sum(Box::new(a), Box::new(b)),
      (Calc::Function(a), b) => Calc::Sum(Box::new(Calc::Function(a)), Box::new(b)),
      (a, Calc::Function(b)) => Calc::Sum(Box::new(a), Box::new(Calc::Function(b))),
      (Calc::Value(a), b) => (a.add(V::try_from(b)?)).into(),
      (a, Calc::Value(b)) => (V::try_from(a)?.add(*b)).into(),
      (a @ Calc::Sum(..), b @ Calc::Sum(..)) => V::try_from(a)?.add(V::try_from(b)?).into(),
    })
  }
}

impl<V: ToCss + std::ops::Mul<f32, Output = V> + TrySign + Clone + std::fmt::Debug> ToCss for Calc<V> {
  fn to_css<W>(&self, dest: &mut Printer<W>) -> Result<(), PrinterError>
  where
    W: std::fmt::Write,
  {
    let was_in_calc = dest.in_calc;
    dest.in_calc = true;

    let res = match self {
      Calc::Value(v) => v.to_css(dest),
      Calc::Number(n) => n.to_css(dest),
      Calc::Sum(a, b) => {
        a.to_css(dest)?;
        // Whitespace is always required.
        let b = &**b;
        if b.is_sign_negative() {
          dest.write_str(" - ")?;
          let b = b.clone() * -1.0;
          b.to_css(dest)
        } else {
          dest.write_str(" + ")?;
          b.to_css(dest)
        }
      }
      Calc::Product(num, calc) => {
        if num.abs() < 1.0 {
          let div = 1.0 / num;
          calc.to_css(dest)?;
          dest.delim('/', true)?;
          div.to_css(dest)
        } else {
          num.to_css(dest)?;
          dest.delim('*', true)?;
          calc.to_css(dest)
        }
      }
      Calc::ProductExpression(left, right) => {
        let (left, right) = if left.resolves_to_number() && right.resolves_to_dimension() {
          (right, left)
        } else {
          (left, right)
        };
        left.to_css(dest)?;
        dest.delim('*', true)?;
        right.to_css(dest)
      }
      Calc::QuotientExpression(value, divisor) => {
        value.to_css(dest)?;
        dest.delim('*', true)?;
        dest.write_str("(1 / ")?;
        divisor.to_css(dest)?;
        dest.write_char(')')
      }
      Calc::Function(f) => f.to_css(dest),
    };

    dest.in_calc = was_in_calc;
    res
  }
}

impl<V: TrySign> TrySign for Calc<V> {
  fn try_sign(&self) -> Option<f32> {
    match self {
      Calc::Number(v) => v.try_sign(),
      Calc::Value(v) => v.try_sign(),
      Calc::Product(c, v) => v.try_sign().map(|s| s * c.sign()),
      Calc::ProductExpression(left, right) => Some(left.try_sign()? * right.try_sign()?),
      Calc::QuotientExpression(value, divisor) => Some(value.try_sign()? / divisor.try_sign()?),
      Calc::Function(f) => f.try_sign(),
      _ => None,
    }
  }
}

impl<V: TrySign> TrySign for MathFunction<V> {
  fn try_sign(&self) -> Option<f32> {
    match self {
      MathFunction::Abs(_) => Some(1.0),
      MathFunction::Max(values) | MathFunction::Min(values) => {
        let mut iter = values.iter();
        if let Some(sign) = iter.next().and_then(|f| f.try_sign()) {
          for value in iter {
            if let Some(s) = value.try_sign() {
              if s != sign {
                return None;
              }
            } else {
              return None;
            }
          }
          return Some(sign);
        } else {
          return None;
        }
      }
      MathFunction::Clamp(a, b, c) => {
        if let (Some(a), Some(b), Some(c)) = (a.try_sign(), b.try_sign(), c.try_sign()) {
          if a == b && b == c {
            return Some(a);
          }
        }
        return None;
      }
      MathFunction::Round(_, a, b) => {
        if let (Some(a), Some(b)) = (a.try_sign(), b.try_sign()) {
          if a == b {
            return Some(a);
          }
        }
        return None;
      }
      MathFunction::Sign(v) => v.try_sign(),
      MathFunction::Calc(v) => v.try_sign(),
      _ => None,
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::stylesheet::PrinterOptions;

  #[test]
  fn parses_random_as_a_contextual_typed_calculation() {
    for source in [
      "random(1px, 10px)",
      "random(element-scoped --Range, 1em, 10px, 2px)",
      "random(fixed calc(1 / 2), 1px, 10px)",
    ] {
      let value = Calc::<Length>::parse_string(source).unwrap();
      assert!(value.resolves_to_dimension(), "{source}");
      let css = value.to_css_string(PrinterOptions::default()).unwrap();
      assert_eq!(Calc::<Length>::parse_string(&css).unwrap(), value);
    }
    for source in [
      "random(1px, 10px, 2)",
      "random(1px, 10px, 2px, 5px)",
      "random(fixed -0.5, 1px, 10px)",
      "random(fixed 10%, 1px, 10px)",
      "random(auto --Range, 1px, 10px)",
      "random(--a --b, 1px, 10px)",
    ] {
      assert!(Calc::<Length>::parse_string(source).is_err(), "{source}");
    }
    assert!(Calc::<Length>::parse_string("random(0.1, 0.7)").unwrap().resolves_to_number());
    assert!(Calc::<Length>::parse_string("calc(random(1, 10) * 1px)").unwrap().resolves_to_dimension());
  }

  #[test]
  fn preserves_tree_counting_math_across_dimensions() {
    for name in ["sibling-count", "sibling-index"] {
      let expression = format!("{}()", name);
      assert!(Calc::<Percentage>::parse_string(&expression).unwrap().resolves_to_number());
      assert!(Calc::<Percentage>::parse_string(&format!("{}(1)", name)).is_err());
      let time = format!("calc(1s * {}())", name);
      assert_eq!(
        Time::parse_string(&time)
          .unwrap()
          .to_css_string(PrinterOptions::default())
          .unwrap(),
        time
      );
      let angle = format!("calc(1deg * {}())", name);
      assert_eq!(
        Angle::parse_string(&angle)
          .unwrap()
          .to_css_string(PrinterOptions::default())
          .unwrap(),
        angle
      );
      assert!(Length::parse_string(&expression).is_err());
    }
  }

  #[test]
  fn validates_progress_dimensions_and_cancels_identical_units() {
    for value in [
      "progress(1em, 0em, 2em)",
      "progress(1khz, 0hz, 2000hz)",
      "progress(1dppx, 0dpi, 192dpi)",
    ] {
      assert_eq!(CSSNumber::parse_string(value).unwrap(), 0.5);
    }
    for value in [
      "progress(1px, 0, 2px)",
      "progress(1px, 0s, 2px)",
      "progress(1, 2)",
      "progress(1, 2, 3, 4)",
    ] {
      assert!(Calc::<Percentage>::parse_string(value).is_err(), "{}", value);
    }
  }

  fn parse_percentage(source: &str, preserve_math_functions: bool) -> Calc<Percentage> {
    let mut input = ParserInput::new(source);
    let mut parser = Parser::new(&mut input);
    parser
      .parse_entirely(|input| {
        if preserve_math_functions {
          Calc::parse_preserving_math_functions(input)
        } else {
          Calc::parse(input)
        }
      })
      .unwrap()
  }

  fn serialize(value: &Calc<Percentage>) -> String {
    value.to_css_string(PrinterOptions::default()).unwrap()
  }

  #[test]
  fn validates_stepped_math_arguments_and_defaults_a_numeric_step() {
    assert_eq!(CSSNumber::parse_string("round(.6)").unwrap(), 1.0);
    assert_eq!(CSSNumber::parse_string("round(down, .6)").unwrap(), 0.0);
    assert_eq!(CSSNumber::parse_string("round(-1.5)").unwrap(), -1.0);
    assert_eq!(CSSNumber::parse_string("round(up, 6, -5)").unwrap(), 10.0);
    assert!(Length::parse_string("round(2px)").is_err());
    for function in ["round", "mod", "rem"] {
      assert!(Calc::<Percentage>::parse_string(&format!("{function}(.5, 25%)")).is_err());
      assert!(Calc::<Percentage>::parse_string(&format!("{function}(25%, .5)")).is_err());
    }
  }

  #[test]
  fn optionally_preserves_math_function_shape() {
    for (source, expected) in [
      ("min( 10%,20%)", "min(10%, 20%)"),
      ("max(10%, 20%)", "max(10%, 20%)"),
      ("clamp(10%,20%, 30%)", "clamp(10%, 20%, 30%)"),
      ("round(10%,3%)", "round(10%, 3%)"),
      ("mod(10%,3%)", "mod(10%, 3%)"),
      ("rem(10%,3%)", "rem(10%, 3%)"),
      ("abs(-10%)", "abs(-10%)"),
      ("hypot(3%,4%)", "hypot(3%, 4%)"),
      ("min(max(10%,20%),30%)", "min(max(10%, 20%), 30%)"),
      ("calc(min(10%,20%) + 5%)", "calc(5% + min(10%, 20%))"),
    ] {
      assert_eq!(serialize(&parse_percentage(source, true)), expected, "{source}");
    }
  }

  #[test]
  fn default_parser_keeps_reducing_static_math_functions() {
    assert_eq!(serialize(&parse_percentage("min(10%, 20%)", false)), "10%");
    assert_eq!(serialize(&parse_percentage("clamp(10%, 20%, 30%)", false)), "20%");
  }

  #[test]
  fn distinguishes_invalid_mixed_sum_result_types() {
    let percentage = parse_percentage("min(10%, 20%)", true);
    assert!(percentage.resolves_to_dimension());
    assert!(!percentage.resolves_to_number());

    let mixed = parse_percentage("calc(1 + 1%)", true);
    assert!(!mixed.resolves_to_dimension());
    assert!(!mixed.resolves_to_number());
  }
}

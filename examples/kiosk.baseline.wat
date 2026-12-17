(module
  (func (export "quote") (param $qty i32) (param $unitCents i32)
    (param $discountCents i32) (result i32)
    (local $total i32)
    (local.set $total
      (i32.sub (i32.mul (local.get $qty) (local.get $unitCents))
               (local.get $discountCents)))
    (if (result i32) (i32.lt_s (local.get $total) (i32.const 0))
      (then (i32.const 0))
      (else (local.get $total)))))

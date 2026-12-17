(module
  (func (export "quote") (param $qty i32) (param $unitCents i32)
    (param $discountCents i32) (result i32)
    (i32.add (i32.mul (local.get $qty) (local.get $unitCents))
             (local.get $discountCents))))

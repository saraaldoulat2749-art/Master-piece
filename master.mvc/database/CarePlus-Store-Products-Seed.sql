-- Optional academic demo inventory. Review prices and quantities before running on CarePlusSystemDB.
-- Idempotent: does not change existing products, prices, stock, orders, or images.
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
BEGIN TRANSACTION;

DECLARE @Seed TABLE
(
    CategoryName nvarchar(120) NOT NULL,
    ProductName nvarchar(200) NOT NULL,
    Description nvarchar(500) NOT NULL,
    UnitPrice decimal(12,2) NOT NULL,
    StockQuantity int NOT NULL,
    ImageUrl nvarchar(1000) NOT NULL
);

INSERT @Seed (CategoryName, ProductName, Description, UnitPrice, StockQuantity, ImageUrl) VALUES
(N'Medical Devices',N'Blood Pressure Monitor',N'Automatic arm monitor for routine blood pressure checks.',35.00,20,N'/images/store/products/blood-pressure-monitor.png'),
(N'Medical Devices',N'Blood Glucose Meter',N'Portable meter for checking blood glucose with test strips.',22.00,24,N'/images/store/products/blood-glucose-meter.png'),
(N'Medical Devices',N'Digital Thermometer',N'Quick-read digital thermometer for home use.',7.25,120,N'/images/store/products/digital-thermometer.png'),
(N'Medical Devices',N'Pulse Oximeter',N'Fingertip device that displays oxygen saturation and pulse.',18.00,25,N'/images/store/products/pulse-oximeter.png'),
(N'Medical Devices',N'Nebulizer Machine',N'Compact nebulizer for prescribed inhalation treatments.',45.00,12,N'/images/store/products/nebulizer-machine.png'),
(N'First Aid',N'First Aid Kit',N'Organized kit with basic dressings and first aid supplies.',12.50,30,N'/images/store/products/first-aid-kit.png'),
(N'First Aid',N'Medical Gauze and Bandages',N'Absorbent gauze pads and bandage rolls for dressings.',4.50,75,N'/images/store/products/medical-gauze-and-bandages.png'),
(N'First Aid',N'Adhesive Bandages',N'Assorted adhesive strips for minor cuts and scrapes.',2.50,100,N'/images/store/products/adhesive-bandages.png'),
(N'First Aid',N'Medical Gloves',N'Disposable examination gloves for hygienic care.',5.00,80,N'/images/store/products/medical-gloves.png'),
(N'First Aid',N'Reusable Hot and Cold Pack',N'Reusable pack for warm or cold comfort therapy.',6.00,45,N'/images/store/products/reusable-hot-and-cold-pack.png'),
(N'Mobility Aids',N'Wheelchair',N'Foldable manual wheelchair with footrests.',115.00,8,N'/images/store/products/wheelchair.png'),
(N'Mobility Aids',N'Medical Crutches',N'Adjustable underarm crutches sold as a pair.',22.00,18,N'/images/store/products/medical-crutches.png'),
(N'Mobility Aids',N'Elderly Walker',N'Lightweight walking frame for added stability.',39.00,14,N'/images/store/products/elderly-walker.png'),
(N'Mobility Aids',N'Adjustable Walking Cane',N'Height-adjustable cane with a comfortable grip.',12.00,30,N'/images/store/products/adjustable-walking-cane.png'),
(N'Mobility Aids',N'Medical Shower Chair',N'Water-resistant shower seat with non-slip feet.',38.00,12,N'/images/store/products/medical-shower-chair.png'),
(N'Orthopedic Supports',N'Back Support Brace',N'Adjustable lumbar support for everyday use.',18.00,30,N'/images/store/products/back-support-brace.png'),
(N'Orthopedic Supports',N'Knee Support Brace',N'Flexible knee support with adjustable straps.',14.00,35,N'/images/store/products/knee-support-brace.png'),
(N'Orthopedic Supports',N'Wrist Support Brace',N'Comfortable wrist brace with secure fastening.',11.00,35,N'/images/store/products/wrist-support-brace.png'),
(N'Orthopedic Supports',N'Cervical Neck Collar',N'Soft cervical collar for prescribed neck support.',13.00,22,N'/images/store/products/cervical-neck-collar.png'),
(N'Orthopedic Supports',N'Compression Stockings',N'Graduated support stockings for daily wear.',16.00,30,N'/images/store/products/compression-stockings.png'),
(N'Mother & Baby Care',N'Baby Diapers',N'Soft absorbent diapers for everyday baby care.',9.00,60,N'/images/store/products/baby-diapers.png'),
(N'Mother & Baby Care',N'Baby Feeding Bottle',N'Easy-clean feeding bottle with soft teat.',6.00,45,N'/images/store/products/baby-feeding-bottle.png'),
(N'Mother & Baby Care',N'Breast Pump',N'Compact pump with collection bottle for expressing milk.',42.00,15,N'/images/store/products/breast-pump.png'),
(N'Mother & Baby Care',N'Baby Thermometer',N'Gentle digital thermometer designed for infants.',10.00,30,N'/images/store/products/baby-thermometer.png'),
(N'Mother & Baby Care',N'Baby Nasal Aspirator',N'Gentle aspirator for clearing a baby''s nose.',8.00,28,N'/images/store/products/baby-nasal-aspirator.png'),
(N'Mother & Baby Care',N'Newborn Care Kit',N'Essential grooming and care tools for newborns.',19.00,20,N'/images/store/products/newborn-care-kit.png'),
(N'Home Care Equipment',N'Adjustable Hospital Bed',N'Adjustable home-care bed with side rails.',390.00,4,N'/images/store/products/adjustable-hospital-bed.png'),
(N'Home Care Equipment',N'Anti-Bedsore Air Mattress',N'Alternating air mattress for pressure care.',79.00,9,N'/images/store/products/anti-bedsore-air-mattress.png'),
(N'Home Care Equipment',N'Adult Diapers',N'Absorbent incontinence briefs for adult care.',12.00,50,N'/images/store/products/adult-diapers.png'),
(N'Home Care Equipment',N'Medical Support Pillow',N'Supportive cushion for rest and positioning.',21.00,20,N'/images/store/products/medical-support-pillow.png'),
(N'Home Care Equipment',N'Overbed Table',N'Height-adjustable bedside table with wheels.',56.00,10,N'/images/store/products/overbed-table.png'),
(N'Physiotherapy',N'Resistance Bands',N'Set of exercise bands with varied resistance.',11.00,40,N'/images/store/products/resistance-bands.png'),
(N'Physiotherapy',N'Exercise Ball',N'Stable exercise ball for guided movement routines.',14.00,28,N'/images/store/products/exercise-ball.png'),
(N'Physiotherapy',N'Hand Grip Strengthener',N'Adjustable grip trainer for hand exercises.',8.00,35,N'/images/store/products/hand-grip-strengthener.png'),
(N'Physiotherapy',N'Rehabilitation Exercise Kit',N'Basic kit of tools for guided rehabilitation exercise.',27.00,20,N'/images/store/products/rehabilitation-exercise-kit.png'),
(N'Physiotherapy',N'Massage Roller',N'Textured roller for muscle self-massage.',16.00,25,N'/images/store/products/massage-roller.png'),
(N'Personal Care',N'Disposable Face Masks',N'Pack of disposable protective face masks.',4.00,100,N'/images/store/products/disposable-face-masks.png'),
(N'Personal Care',N'Hand Sanitizer',N'Pump bottle of hand sanitizer for routine hygiene.',3.75,160,N'/images/store/products/hand-sanitizer.png'),
(N'Personal Care',N'Medical Wipes',N'Convenient pack of disposable cleansing wipes.',3.50,80,N'/images/store/products/medical-wipes.png'),
(N'Personal Care',N'Moisturizing Skin Cream',N'Gentle moisturizing cream for daily skin care.',7.00,45,N'/images/store/products/moisturizing-skin-cream.png'),
(N'Personal Care',N'Personal Hygiene Kit',N'Compact set of everyday personal hygiene essentials.',15.00,25,N'/images/store/products/personal-hygiene-kit.png');

INSERT dbo.Category (CategoryName)
SELECT DISTINCT seed.CategoryName
FROM @Seed AS seed
WHERE NOT EXISTS (SELECT 1 FROM dbo.Category AS category WHERE category.CategoryName = seed.CategoryName);

INSERT dbo.Product (CategoryID, ProductName, Description, UnitPrice, StockQuantity, IsActive)
SELECT category.CategoryID, seed.ProductName, seed.Description, seed.UnitPrice, seed.StockQuantity, 1
FROM @Seed AS seed
JOIN dbo.Category AS category ON category.CategoryName = seed.CategoryName
WHERE NOT EXISTS (SELECT 1 FROM dbo.Product AS product WHERE product.ProductName = seed.ProductName);

INSERT dbo.ProductImage (ProductID, ImageUrl, IsPrimary, SortOrder)
SELECT product.ProductID, seed.ImageUrl, 1, 0
FROM @Seed AS seed
JOIN dbo.Product AS product ON product.ProductName = seed.ProductName
WHERE NOT EXISTS (SELECT 1 FROM dbo.ProductImage AS image WHERE image.ProductID = product.ProductID AND image.IsPrimary = 1);

COMMIT TRANSACTION;

<?php

namespace App\Models;

use MongoDB\Laravel\Eloquent\Model;

class Product extends Model
{
    protected $connection = 'mongodb';
    protected $collection = 'products';

    protected $fillable = [
        'product_code',
        'name',
        'image',
        'category',
        'selling_price',
        'cost_price',
        'is_active',
    ];

    protected $casts = [
        'selling_price' => 'float',
        'cost_price' => 'float',
        'is_active' => 'boolean',
    ];

    // Otomatis menyertakan field image_url saat model di-convert ke JSON/Array
    protected $appends = ['image_url'];

    const CREATED_AT = 'createdAt';
    const UPDATED_AT = 'updatedAt';

    /**
     * Accessor untuk mendapatkan full URL gambar dari folder public
     */
    public function getImageUrlAttribute(): ?string
    {
        if (!$this->image) {
            return null;
        }

        if (filter_var($this->image, FILTER_VALIDATE_URL)) {
            return $this->image;
        }

        return asset($this->image);
    }
}
